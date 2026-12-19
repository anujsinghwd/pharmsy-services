import { UserRole, type Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

const pharmacyListSelect = {
  id: true,
  name: true,
  address: true,
  city: true,
  state: true,
  pincode: true,
  phone: true,
  email: true,
  gstin: true,
  dlNumber: true,
  invoicePrefix: true,
  nearExpiryDays: true,
  defaultLowStockQty: true,
  invoiceFooterNote: true,
  isActive: true,
  subscriptionPlan: true,
  subscriptionStatus: true,
  subscriptionStartsAt: true,
  subscriptionEndsAt: true,
  subscriptionNotes: true,
  createdAt: true,
  updatedAt: true,
  users: {
    where: { role: UserRole.OWNER },
    select: {
      id: true,
      fullName: true,
      username: true,
      phone: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
  },
  _count: {
    select: {
      users: true,
      medicines: true,
      sales: true,
      businessDocuments: true,
    },
  },
} satisfies Prisma.PharmacySelect;

export type SuperAdminPharmacyRecord = Prisma.PharmacyGetPayload<{
  select: typeof pharmacyListSelect;
}>;

export const superAdminRepository = {
  findManyPharmacies(
    filters: { q?: string; isActive?: boolean },
    db: DbClient = prisma,
  ) {
    const q = filters.q?.trim();
    return db.pharmacy.findMany({
      where: {
        ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { city: { contains: q, mode: 'insensitive' } },
                { state: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
                { gstin: { contains: q, mode: 'insensitive' } },
                { dlNumber: { contains: q, mode: 'insensitive' } },
                {
                  users: {
                    some: {
                      role: UserRole.OWNER,
                      OR: [
                        { fullName: { contains: q, mode: 'insensitive' } },
                        { username: { contains: q, mode: 'insensitive' } },
                      ],
                    },
                  },
                },
              ],
            }
          : {}),
      },
      select: pharmacyListSelect,
      orderBy: { createdAt: 'desc' },
    });
  },

  findPharmacyById(id: string, db: DbClient = prisma) {
    return db.pharmacy.findUnique({
      where: { id },
      select: pharmacyListSelect,
    });
  },

  updatePharmacy(
    id: string,
    data: Prisma.PharmacyUpdateInput,
    db: DbClient = prisma,
  ) {
    return db.pharmacy.update({
      where: { id },
      data,
      select: pharmacyListSelect,
    });
  },

  findOwnerUserInPharmacy(pharmacyId: string, userId: string, db: DbClient = prisma) {
    return db.user.findFirst({
      where: { id: userId, pharmacyId, role: UserRole.OWNER },
      select: {
        id: true,
        pharmacyId: true,
        fullName: true,
        username: true,
        phone: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
  },

  updateOwnerUser(
    userId: string,
    pharmacyId: string,
    data: Prisma.UserUpdateInput,
    db: DbClient = prisma,
  ) {
    return db.user.update({
      where: { id: userId, pharmacyId, role: UserRole.OWNER },
      data,
      select: {
        id: true,
        pharmacyId: true,
        fullName: true,
        username: true,
        phone: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
  },

  createAuditLog(
    data: {
      superAdminId: string;
      pharmacyId?: string;
      entityType: string;
      entityId: string;
      action: string;
      oldValues?: Prisma.InputJsonValue;
      newValues?: Prisma.InputJsonValue;
      reason?: string;
    },
    db: DbClient = prisma,
  ) {
    return db.superAdminAuditLog.create({ data });
  },

  listAuditLogs(
    filters: { pharmacyId?: string },
    options: { skip?: number; take?: number } = {},
    db: DbClient = prisma,
  ) {
    return db.superAdminAuditLog.findMany({
      where: {
        ...(filters.pharmacyId ? { pharmacyId: filters.pharmacyId } : {}),
      },
      include: {
        superAdmin: {
          select: { id: true, fullName: true, username: true },
        },
        pharmacy: {
          select: { id: true, name: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      ...(options.take !== undefined ? { take: options.take } : {}),
    });
  },

  countAuditLogs(filters: { pharmacyId?: string }, db: DbClient = prisma) {
    return db.superAdminAuditLog.count({
      where: {
        ...(filters.pharmacyId ? { pharmacyId: filters.pharmacyId } : {}),
      },
    });
  },
};
