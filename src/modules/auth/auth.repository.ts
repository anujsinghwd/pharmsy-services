import { prisma, type DbClient } from '../../db/prisma.js';

export const authRepository = {
  countPharmacies(db: DbClient = prisma) {
    return db.pharmacy.count();
  },

  findUserByUsername(username: string, db: DbClient = prisma) {
    return db.user.findUnique({
      where: { username },
      include: {
        pharmacy: {
          select: { id: true, name: true, invoicePrefix: true, isActive: true },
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
          select: { id: true, name: true, invoicePrefix: true, isActive: true },
        },
      },
    });
  },

  updateLastLogin(userId: string, db: DbClient = prisma) {
    return db.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
  },

  updatePasswordHash(userId: string, passwordHash: string, db: DbClient = prisma) {
    return db.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
  },
};
