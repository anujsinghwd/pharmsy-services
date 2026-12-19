import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { UserRole } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';
import { computeSubscriptionState } from '../../lib/subscription.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { authRepository } from './auth.repository.js';
import type { ChangePasswordInput, LoginInput } from './auth.schema.js';

export type AccountType = 'PHARMACY_USER' | 'SUPER_ADMIN';

export type JwtClaims =
  | {
      accountType: 'PHARMACY_USER';
      userId: string;
      pharmacyId: string;
      role: UserRole;
      fullName: string;
    }
  | {
      accountType: 'SUPER_ADMIN';
      userId: string;
      role: 'SUPER_ADMIN';
      fullName: string;
    };

function issueAccessToken(claims: JwtClaims): string {
  return jwt.sign(claims, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

async function loginPharmacyUser(username: string, password: string) {
  const user = await authRepository.findUserByUsername(username);
  if (!user) return null;

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    throw new AppError(401, 'Invalid username or password');
  }
  if (!user.isActive) {
    throw new AppError(
      403,
      'Your account has been deactivated. Contact your pharmacy owner or platform administrator.',
    );
  }
  if (!user.pharmacy.isActive) {
    throw new AppError(
      403,
      'This pharmacy account has been deactivated. Contact the platform administrator.',
    );
  }

  await prisma.$transaction(async (tx) => {
    await authRepository.updateLastLogin(user.id, user.pharmacyId, tx);
    await auditRepository.create(
      {
        pharmacyId: user.pharmacyId,
        entityType: 'User',
        entityId: user.id,
        action: 'USER_LOGIN',
        performedById: user.id,
        newValues: { username: user.username, role: user.role },
      },
      tx,
    );
  });

  const subscription = computeSubscriptionState(user.pharmacy);
  const token = issueAccessToken({
    accountType: 'PHARMACY_USER',
    userId: user.id,
    pharmacyId: user.pharmacyId,
    role: user.role,
    fullName: user.fullName,
  });

  return {
    token,
    expiresIn: env.JWT_EXPIRES_IN,
    user: {
      id: user.id,
      accountType: 'PHARMACY_USER' as const,
      pharmacyId: user.pharmacyId,
      pharmacyName: user.pharmacy.name,
      fullName: user.fullName,
      username: user.username,
      role: user.role,
      subscription,
    },
  };
}

async function loginSuperAdmin(username: string, password: string) {
  const admin = await authRepository.findSuperAdminByUsername(username);
  if (!admin) return null;

  const valid = await bcrypt.compare(password, admin.passwordHash);
  if (!valid) {
    throw new AppError(401, 'Invalid username or password');
  }
  if (!admin.isActive) {
    throw new AppError(403, 'Super admin account is deactivated.');
  }

  await prisma.$transaction(async (tx) => {
    await authRepository.updateSuperAdminLastLogin(admin.id, tx);
    await tx.superAdminAuditLog.create({
      data: {
        superAdminId: admin.id,
        entityType: 'SuperAdmin',
        entityId: admin.id,
        action: 'SUPER_ADMIN_LOGIN',
        newValues: { username: admin.username },
      },
    });
  });

  const token = issueAccessToken({
    accountType: 'SUPER_ADMIN',
    userId: admin.id,
    role: 'SUPER_ADMIN',
    fullName: admin.fullName,
  });

  return {
    token,
    expiresIn: env.JWT_EXPIRES_IN,
    user: {
      id: admin.id,
      accountType: 'SUPER_ADMIN' as const,
      pharmacyId: null,
      pharmacyName: 'MedDesk Platform',
      fullName: admin.fullName,
      username: admin.username,
      email: admin.email,
      role: 'SUPER_ADMIN' as const,
      subscription: null,
    },
  };
}

export const authService = {
  async getStatus() {
    const count = await authRepository.countPharmacies();
    return { initialized: count > 0, tenantCount: count };
  },

  async login(input: LoginInput) {
    if (input.loginAs === 'SUPER_ADMIN') {
      const adminResult = await loginSuperAdmin(input.username, input.password);
      if (!adminResult) {
        throw new AppError(401, 'Invalid super admin username or password');
      }
      return adminResult;
    }

    if (input.loginAs === 'PHARMACY_USER') {
      const userResult = await loginPharmacyUser(input.username, input.password);
      if (!userResult) {
        throw new AppError(401, 'Invalid username or password');
      }
      return userResult;
    }

    // Auto-detect account type if loginAs omitted
    const userResult = await loginPharmacyUser(input.username, input.password);
    if (userResult) return userResult;

    const adminResult = await loginSuperAdmin(input.username, input.password);
    if (adminResult) return adminResult;

    throw new AppError(401, 'Invalid username or password');
  },

  async getMe(userId: string, accountType: AccountType) {
    if (accountType === 'SUPER_ADMIN') {
      const admin = await authRepository.findSuperAdminById(userId);
      if (!admin || !admin.isActive) {
        throw new AppError(401, 'Super admin account not found or inactive');
      }
      return {
        id: admin.id,
        accountType: 'SUPER_ADMIN' as const,
        pharmacyId: null,
        pharmacyName: 'MedDesk Platform',
        fullName: admin.fullName,
        username: admin.username,
        email: admin.email,
        role: 'SUPER_ADMIN' as const,
        lastLoginAt: admin.lastLoginAt,
        subscription: null,
      };
    }

    const user = await authRepository.findUserAuthState(userId);
    if (!user || !user.isActive || !user.pharmacy.isActive) {
      throw new AppError(401, 'Account or pharmacy tenant not found or inactive');
    }
    return {
      id: user.id,
      accountType: 'PHARMACY_USER' as const,
      pharmacyId: user.pharmacyId,
      pharmacyName: user.pharmacy.name,
      fullName: user.fullName,
      username: user.username,
      role: user.role,
      lastLoginAt: user.lastLoginAt,
      subscription: computeSubscriptionState(user.pharmacy),
    };
  },

  async refreshToken(userId: string, accountType: AccountType) {
    if (accountType === 'SUPER_ADMIN') {
      const admin = await authRepository.findSuperAdminById(userId);
      if (!admin || !admin.isActive) {
        throw new AppError(401, 'Super admin account not found or inactive');
      }
      const token = issueAccessToken({
        accountType: 'SUPER_ADMIN',
        userId: admin.id,
        role: 'SUPER_ADMIN',
        fullName: admin.fullName,
      });
      return {
        token,
        expiresIn: env.JWT_EXPIRES_IN,
        user: {
          id: admin.id,
          accountType: 'SUPER_ADMIN' as const,
          pharmacyId: null,
          pharmacyName: 'MedDesk Platform',
          fullName: admin.fullName,
          username: admin.username,
          email: admin.email,
          role: 'SUPER_ADMIN' as const,
          subscription: null,
        },
      };
    }

    const user = await authRepository.findUserAuthState(userId);
    if (!user || !user.isActive || !user.pharmacy.isActive) {
      throw new AppError(401, 'Account or pharmacy tenant not found or inactive');
    }

    const token = issueAccessToken({
      accountType: 'PHARMACY_USER',
      userId: user.id,
      pharmacyId: user.pharmacyId,
      role: user.role,
      fullName: user.fullName,
    });

    return {
      token,
      expiresIn: env.JWT_EXPIRES_IN,
      user: {
        id: user.id,
        accountType: 'PHARMACY_USER' as const,
        pharmacyId: user.pharmacyId,
        pharmacyName: user.pharmacy.name,
        fullName: user.fullName,
        username: user.username,
        role: user.role,
        subscription: computeSubscriptionState(user.pharmacy),
      },
    };
  },

  async changePassword(
    userId: string,
    accountType: AccountType,
    input: ChangePasswordInput,
  ) {
    if (accountType === 'SUPER_ADMIN') {
      const admin = await authRepository.findSuperAdminById(userId);
      if (!admin || !admin.isActive) {
        throw new AppError(401, 'Account not found or inactive');
      }
      const matches = await bcrypt.compare(input.currentPassword, admin.passwordHash);
      if (!matches) {
        throw new AppError(400, 'Current password is incorrect');
      }
      const nextHash = await bcrypt.hash(input.newPassword, 10);
      await prisma.$transaction(async (tx) => {
        await authRepository.updateSuperAdminPasswordHash(userId, nextHash, tx);
        await tx.superAdminAuditLog.create({
          data: {
            superAdminId: admin.id,
            entityType: 'SuperAdmin',
            entityId: admin.id,
            action: 'CHANGE_PASSWORD',
          },
        });
      });
      return { message: 'Password updated successfully' };
    }

    const user = await authRepository.findUserAuthState(userId);
    if (!user || !user.isActive || !user.pharmacy.isActive) {
      throw new AppError(401, 'Account or pharmacy tenant not found or inactive');
    }

    const matches = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!matches) {
      throw new AppError(400, 'Current password is incorrect');
    }

    const nextHash = await bcrypt.hash(input.newPassword, 10);

    await prisma.$transaction(async (tx) => {
      await authRepository.updatePasswordHash(userId, user.pharmacyId, nextHash, tx);
      await auditRepository.create(
        {
          pharmacyId: user.pharmacyId,
          entityType: 'User',
          entityId: user.id,
          action: 'CHANGE_PASSWORD',
          performedById: user.id,
        },
        tx,
      );
    });

    return { message: 'Password updated successfully' };
  },
};
