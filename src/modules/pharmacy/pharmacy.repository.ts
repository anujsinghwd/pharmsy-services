import { SubscriptionPlan, SubscriptionStatus, type Prisma, type UserRole } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';
import type { UpdateProfileInput, UpdateUserInput } from './pharmacy.schema.js';

const userPublicSelect = {
  id: true,
  fullName: true,
  username: true,
  phone: true,
  role: true,
  permissions: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

export const pharmacyRepository = {
  createPharmacy(
    data: {
      name: string;
      address: string;
      city?: string;
      state?: string;
      pincode?: string;
      phone: string;
      email?: string;
      gstin?: string;
      dlNumber?: string;
      invoicePrefix: string;
      subscriptionPlan?: SubscriptionPlan;
      subscriptionStatus?: SubscriptionStatus;
      subscriptionStartsAt?: Date;
      subscriptionEndsAt?: Date | null;
    },
    db: DbClient = prisma,
  ) {
    return db.pharmacy.create({ data });
  },

  findPharmacyById(id: string, db: DbClient = prisma) {
    return db.pharmacy.findUnique({ where: { id } });
  },

  updatePharmacy(id: string, data: UpdateProfileInput, db: DbClient = prisma) {
    return db.pharmacy.update({ where: { id }, data });
  },

  incrementNextInvoiceNumber(id: string, db: DbClient = prisma) {
    return db.pharmacy.update({
      where: { id },
      data: { nextInvoiceNumber: { increment: 1 } },
    });
  },

  findUserByUsername(username: string, db: DbClient = prisma) {
    return db.user.findUnique({ where: { username } });
  },

  findUserByIdInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.user.findFirst({ where: { id, pharmacyId } });
  },

  listUsers(
    pharmacyId: string,
    options: { skip?: number; take?: number } = {},
    db: DbClient = prisma,
  ) {
    return db.user.findMany({
      where: { pharmacyId },
      select: userPublicSelect,
      orderBy: { createdAt: 'asc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      ...(options.take !== undefined ? { take: options.take } : {}),
    });
  },

  countUsers(pharmacyId: string, db: DbClient = prisma) {
    return db.user.count({ where: { pharmacyId } });
  },

  createUser(
    data: {
      pharmacyId: string;
      fullName: string;
      username: string;
      phone?: string;
      passwordHash: string;
      role: UserRole;
      permissions?: Prisma.InputJsonValue;
    },
    db: DbClient = prisma,
  ) {
    return db.user.create({
      data: {
        pharmacyId: data.pharmacyId,
        fullName: data.fullName,
        username: data.username,
        phone: data.phone,
        passwordHash: data.passwordHash,
        role: data.role,
        permissions: data.permissions ?? {},
      },
      select: userPublicSelect,
    });
  },

  updateUserLastLogin(id: string, db: DbClient = prisma) {
    return db.user.update({
      where: { id },
      data: { lastLoginAt: new Date() },
    });
  },

  updateUser(id: string, data: Omit<UpdateUserInput, 'reason'>, db: DbClient = prisma) {
    return db.user.update({
      where: { id },
      data,
      select: userPublicSelect,
    });
  },

  listUserActivity(
    pharmacyId: string,
    userId?: string,
    options: { skip?: number; take?: number } = {},
    db: DbClient = prisma,
  ) {
    return db.auditLog.findMany({
      where: {
        pharmacyId,
        ...(userId ? { performedById: userId } : {}),
      },
      include: {
        performedBy: {
          select: { id: true, fullName: true, username: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 200,
    });
  },

  countUserActivity(pharmacyId: string, userId?: string, db: DbClient = prisma) {
    return db.auditLog.count({
      where: {
        pharmacyId,
        ...(userId ? { performedById: userId } : {}),
      },
    });
  },
};
