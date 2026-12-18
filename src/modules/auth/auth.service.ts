import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { UserRole } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { authRepository } from './auth.repository.js';
import type { ChangePasswordInput, LoginInput } from './auth.schema.js';

export interface JwtClaims {
  userId: string;
  pharmacyId: string;
  role: UserRole;
  fullName: string;
}

function issueAccessToken(claims: JwtClaims): string {
  return jwt.sign(claims, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export const authService = {
  async getStatus() {
    const count = await authRepository.countPharmacies();
    return { initialized: count > 0, tenantCount: count };
  },

  async login(input: LoginInput) {
    const user = await authRepository.findUserByUsername(input.username);
    if (!user || !user.isActive || !user.pharmacy.isActive) {
      throw new AppError(401, 'Invalid username or password');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, 'Invalid username or password');
    }

    await prisma.$transaction(async (tx) => {
      await authRepository.updateLastLogin(user.id, tx);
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

    const token = issueAccessToken({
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
        pharmacyId: user.pharmacyId,
        pharmacyName: user.pharmacy.name,
        fullName: user.fullName,
        username: user.username,
        role: user.role,
      },
    };
  },

  async getMe(userId: string) {
    const user = await authRepository.findUserAuthState(userId);
    if (!user || !user.isActive || !user.pharmacy.isActive) {
      throw new AppError(401, 'Account or pharmacy tenant not found or inactive');
    }
    return {
      id: user.id,
      pharmacyId: user.pharmacyId,
      pharmacyName: user.pharmacy.name,
      fullName: user.fullName,
      username: user.username,
      role: user.role,
      lastLoginAt: user.lastLoginAt,
    };
  },

  async refreshToken(userId: string) {
    const user = await authRepository.findUserAuthState(userId);
    if (!user || !user.isActive || !user.pharmacy.isActive) {
      throw new AppError(401, 'Account or pharmacy tenant not found or inactive');
    }

    const token = issueAccessToken({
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
        pharmacyId: user.pharmacyId,
        pharmacyName: user.pharmacy.name,
        fullName: user.fullName,
        username: user.username,
        role: user.role,
      },
    };
  },

  async changePassword(userId: string, input: ChangePasswordInput) {
    const user = await authRepository.findUserAuthState(userId);
    if (!user || !user.isActive) {
      throw new AppError(401, 'Account not found or inactive');
    }

    const matches = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!matches) {
      throw new AppError(400, 'Current password is incorrect');
    }

    const nextHash = await bcrypt.hash(input.newPassword, 10);

    await prisma.$transaction(async (tx) => {
      await authRepository.updatePasswordHash(userId, nextHash, tx);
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
