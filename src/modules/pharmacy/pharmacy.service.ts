import bcrypt from 'bcryptjs';
import { SubscriptionPlan, SubscriptionStatus, UserRole } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import {
  generateInvoiceNumber,
  getPharmacyCode,
} from '../../lib/documentNumber.js';
import { runPaginatedQuery, type PaginationParams } from '../../lib/pagination.js';
import { addOneMonth } from '../../lib/subscription.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { authRepository } from '../auth/auth.repository.js';
import { authService } from '../auth/auth.service.js';
import { customersRepository } from '../parties/customers.repository.js';
import { pharmacyRepository } from './pharmacy.repository.js';
import type {
  CreateUserInput,
  LoginInput,
  SetupInput,
  UpdateProfileInput,
  UpdateUserInput,
} from './pharmacy.schema.js';

export const pharmacyService = {
  async setup(input: SetupInput) {
    const existingUser = await pharmacyRepository.findUserByUsername(input.username);
    const existingAdmin = await authRepository.findSuperAdminByUsername(input.username);
    if (existingUser || existingAdmin) {
      throw new AppError(409, `Username "${input.username}" is already taken`);
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const registeredAt = new Date();
    const defaultEndsAt = addOneMonth(registeredAt);

    return prisma.$transaction(async (tx) => {
      const pharmacy = await pharmacyRepository.createPharmacy(
        {
          name: input.pharmacyName,
          address: input.address,
          city: input.city,
          state: input.state,
          country: input.country ?? 'India',
          pincode: input.pincode,
          phone: input.phone,
          email: input.email,
          gstin: input.gstin,
          dlNumber: input.dlNumber,
          invoicePrefix: input.invoicePrefix,
          subscriptionPlan: SubscriptionPlan.TRIAL,
          subscriptionStatus: SubscriptionStatus.TRIAL,
          subscriptionStartsAt: registeredAt,
          subscriptionEndsAt: defaultEndsAt,
        },
        tx,
      );

      const owner = await pharmacyRepository.createUser(
        {
          pharmacyId: pharmacy.id,
          fullName: input.ownerName,
          username: input.username,
          phone: input.phone,
          passwordHash,
          role: UserRole.OWNER,
        },
        tx,
      );

      // PRD 5.4: Cash customers use the default cash account
      await customersRepository.create(
        {
          pharmacyId: pharmacy.id,
          name: 'Walk-in Cash Customer',
          isDefaultCash: true,
          isCreditAllowed: false,
          defaultDiscountPct: 0,
          creditLimit: 0,
          openingBalance: 0,
          currentBalance: 0,
        },
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId: pharmacy.id,
          entityType: 'Pharmacy',
          entityId: pharmacy.id,
          action: 'INITIAL_SETUP',
          performedById: owner.id,
          newValues: { pharmacyName: pharmacy.name, ownerUsername: owner.username },
        },
        tx,
      );

      return { pharmacy, owner };
    });
  },

  login(input: LoginInput) {
    return authService.login(input);
  },

  async getProfile(pharmacyId: string) {
    const pharmacy = await pharmacyRepository.findPharmacyById(pharmacyId);
    if (!pharmacy) throw new AppError(404, 'Pharmacy not found');
    const pharmacyCode = getPharmacyCode(pharmacy.id);
    return {
      ...pharmacy,
      pharmacyCode,
      invoiceNumberSample: generateInvoiceNumber({
        pharmacyId: pharmacy.id,
        invoicePrefix: pharmacy.invoicePrefix,
        sequence: pharmacy.nextInvoiceNumber,
      }),
    };
  },

  async updateProfile(pharmacyId: string, actorId: string, input: UpdateProfileInput) {
    const before = await pharmacyRepository.findPharmacyById(pharmacyId);
    if (!before) throw new AppError(404, 'Pharmacy not found');

    return prisma.$transaction(async (tx) => {
      const updated = await pharmacyRepository.updatePharmacy(pharmacyId, input, tx);
      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'Pharmacy',
          entityId: pharmacyId,
          action: 'UPDATE_PROFILE',
          performedById: actorId,
          oldValues: before,
          newValues: updated,
        },
        tx,
      );
      return updated;
    });
  },

  listUsers(pharmacyId: string) {
    return pharmacyRepository.listUsers(pharmacyId);
  },

  listUsersPaginated(pharmacyId: string, pagination: PaginationParams) {
    return runPaginatedQuery(
      () => pharmacyRepository.countUsers(pharmacyId),
      (skip, take) => pharmacyRepository.listUsers(pharmacyId, { skip, take }),
      pagination,
    );
  },

  listUserActivity(pharmacyId: string, userId?: string) {
    return pharmacyRepository.listUserActivity(pharmacyId, userId);
  },

  listUserActivityPaginated(
    pharmacyId: string,
    userId: string | undefined,
    pagination: PaginationParams,
  ) {
    return runPaginatedQuery(
      () => pharmacyRepository.countUserActivity(pharmacyId, userId),
      (skip, take) =>
        pharmacyRepository.listUserActivity(pharmacyId, userId, { skip, take }),
      pagination,
    );
  },

  async createUser(pharmacyId: string, actorId: string, input: CreateUserInput) {
    const existing = await pharmacyRepository.findUserByUsername(input.username);
    const existingAdmin = await authRepository.findSuperAdminByUsername(input.username);
    if (existing || existingAdmin) {
      throw new AppError(409, `Username "${input.username}" is already taken`);
    }

    const passwordHash = await bcrypt.hash(input.password, 10);

    return prisma.$transaction(async (tx) => {
      const user = await pharmacyRepository.createUser(
        {
          pharmacyId,
          fullName: input.fullName,
          username: input.username,
          phone: input.phone,
          passwordHash,
          role: input.role,
          permissions: input.permissions ?? {},
        },
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'User',
          entityId: user.id,
          action: 'CREATE_USER',
          performedById: actorId,
          newValues: user,
        },
        tx,
      );

      return user;
    });
  },

  async updateUser(
    pharmacyId: string,
    actorId: string,
    targetId: string,
    input: UpdateUserInput,
  ) {
    // PRD 5.1: Users cannot modify permissions assigned to their own accounts.
    if (
      targetId === actorId &&
      (input.role !== undefined || input.permissions !== undefined || input.isActive === false)
    ) {
      throw new AppError(
        403,
        'Users cannot modify permissions, role, or active status of their own account',
      );
    }

    const before = await pharmacyRepository.findUserByIdInPharmacy(targetId, pharmacyId);
    if (!before) throw new AppError(404, 'User not found');

    const { reason, ...userPatch } = input;

    return prisma.$transaction(async (tx) => {
      const user = await pharmacyRepository.updateUser(targetId, pharmacyId, userPatch, tx);
      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'User',
          entityId: targetId,
          action: 'UPDATE_USER',
          performedById: actorId,
          oldValues: {
            fullName: before.fullName,
            phone: before.phone,
            role: before.role,
            permissions: before.permissions,
            isActive: before.isActive,
          },
          newValues: {
            fullName: user.fullName,
            phone: user.phone,
            role: user.role,
            permissions: user.permissions,
            isActive: user.isActive,
          },
          reason,
        },
        tx,
      );
      return user;
    });
  },
};
