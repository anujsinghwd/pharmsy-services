import { prisma, type DbClient } from '../../db/prisma.js';

const pharmacyAuthSelect = {
  id: true,
  name: true,
  invoicePrefix: true,
  isActive: true,
  subscriptionPlan: true,
  subscriptionStatus: true,
  subscriptionStartsAt: true,
  subscriptionEndsAt: true,
  subscriptionNotes: true,
} as const;

export const authRepository = {
  countPharmacies(db: DbClient = prisma) {
    return db.pharmacy.count();
  },

  findUserByUsername(username: string, db: DbClient = prisma) {
    return db.user.findUnique({
      where: { username },
      include: {
        pharmacy: {
          select: pharmacyAuthSelect,
        },
      },
    });
  },

  findUserAuthState(userId: string, db: DbClient = prisma) {
    return db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        pharmacyId: true,
        fullName: true,
        username: true,
        role: true,
        isActive: true,
        passwordHash: true,
        lastLoginAt: true,
        pharmacy: {
          select: pharmacyAuthSelect,
        },
      },
    });
  },

  updateLastLogin(userId: string, pharmacyId: string, db: DbClient = prisma) {
    return db.user.update({
      where: { id: userId, pharmacyId },
      data: { lastLoginAt: new Date() },
    });
  },

  updatePasswordHash(
    userId: string,
    pharmacyId: string,
    passwordHash: string,
    db: DbClient = prisma,
  ) {
    return db.user.update({
      where: { id: userId, pharmacyId },
      data: { passwordHash },
    });
  },

  findSuperAdminByUsername(username: string, db: DbClient = prisma) {
    return db.superAdmin.findUnique({
      where: { username },
    });
  },

  findSuperAdminById(id: string, db: DbClient = prisma) {
    return db.superAdmin.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        username: true,
        email: true,
        passwordHash: true,
        isActive: true,
        lastLoginAt: true,
      },
    });
  },

  updateSuperAdminLastLogin(id: string, db: DbClient = prisma) {
    return db.superAdmin.update({
      where: { id },
      data: { lastLoginAt: new Date() },
    });
  },

  updateSuperAdminPasswordHash(id: string, passwordHash: string, db: DbClient = prisma) {
    return db.superAdmin.update({
      where: { id },
      data: { passwordHash },
    });
  },
};
