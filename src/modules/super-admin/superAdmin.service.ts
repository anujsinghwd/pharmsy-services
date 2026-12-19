import { prisma } from '../../db/prisma.js';
import {
  paginateArray,
  runPaginatedQuery,
  type PaginationParams,
} from '../../lib/pagination.js';
import {
  computeSubscriptionState,
  type EffectiveSubscriptionStatus,
} from '../../lib/subscription.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  superAdminRepository,
  type SuperAdminPharmacyRecord,
} from './superAdmin.repository.js';
import type {
  UpdateOwnerUserInput,
  UpdatePharmacyBySuperAdminInput,
  UpdateSubscriptionInput,
} from './superAdmin.schema.js';

function serializePharmacy(record: SuperAdminPharmacyRecord) {
  const subscription = computeSubscriptionState(record);
  return {
    id: record.id,
    name: record.name,
    address: record.address,
    city: record.city,
    state: record.state,
    pincode: record.pincode,
    phone: record.phone,
    email: record.email,
    gstin: record.gstin,
    dlNumber: record.dlNumber,
    invoicePrefix: record.invoicePrefix,
    nearExpiryDays: record.nearExpiryDays,
    defaultLowStockQty: record.defaultLowStockQty,
    invoiceFooterNote: record.invoiceFooterNote,
    isActive: record.isActive,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    subscription,
    owners: record.users,
    counts: record._count,
  };
}

export const superAdminService = {
  async listPharmacies(
    filters: {
      q?: string;
      isActive?: boolean;
      subscriptionStatus?: EffectiveSubscriptionStatus;
    },
    pagination?: PaginationParams | null,
  ) {
    const allRows = await superAdminRepository.findManyPharmacies({
      q: filters.q,
      isActive: filters.isActive,
    });
    const allSerialized = allRows.map(serializePharmacy);

    // Compute platform-wide summary over matching query/active scope
    const summary = {
      totalPharmacies: allSerialized.length,
      activePharmacies: 0,
      inactivePharmacies: 0,
      trialSubscriptions: 0,
      activeSubscriptions: 0,
      expiringSoonSubscriptions: 0,
      expiredSubscriptions: 0,
      suspendedSubscriptions: 0,
      totalOwners: 0,
    };

    for (const p of allSerialized) {
      if (p.isActive) summary.activePharmacies += 1;
      else summary.inactivePharmacies += 1;

      summary.totalOwners += p.owners.length;

      switch (p.subscription.effectiveStatus) {
        case 'TRIAL':
          summary.trialSubscriptions += 1;
          break;
        case 'ACTIVE':
          summary.activeSubscriptions += 1;
          break;
        case 'EXPIRING_SOON':
          summary.expiringSoonSubscriptions += 1;
          break;
        case 'EXPIRED':
          summary.expiredSubscriptions += 1;
          break;
        case 'SUSPENDED':
          summary.suspendedSubscriptions += 1;
          break;
      }
    }

    const filtered = filters.subscriptionStatus
      ? allSerialized.filter(
          (p) => p.subscription.effectiveStatus === filters.subscriptionStatus,
        )
      : allSerialized;

    if (pagination) {
      return {
        ...paginateArray(filtered, pagination),
        summary,
      };
    }

    return {
      items: filtered,
      summary,
    };
  },

  async getPharmacy(id: string) {
    const pharmacy = await superAdminRepository.findPharmacyById(id);
    if (!pharmacy) {
      throw new AppError(404, 'Pharmacy tenant not found');
    }
    return serializePharmacy(pharmacy);
  },

  async updatePharmacy(
    superAdminId: string,
    pharmacyId: string,
    input: UpdatePharmacyBySuperAdminInput,
  ) {
    const before = await superAdminRepository.findPharmacyById(pharmacyId);
    if (!before) {
      throw new AppError(404, 'Pharmacy tenant not found');
    }

    const { reason, ...fields } = input;
    const updated = await prisma.$transaction(async (tx) => {
      const next = await superAdminRepository.updatePharmacy(pharmacyId, fields, tx);

      await superAdminRepository.createAuditLog(
        {
          superAdminId,
          pharmacyId,
          entityType: 'Pharmacy',
          entityId: pharmacyId,
          action:
            input.isActive !== undefined && input.isActive !== before.isActive
              ? input.isActive
                ? 'ACTIVATE_PHARMACY'
                : 'DEACTIVATE_PHARMACY'
              : 'UPDATE_PHARMACY',
          oldValues: {
            name: before.name,
            phone: before.phone,
            city: before.city,
            gstin: before.gstin,
            isActive: before.isActive,
          },
          newValues: {
            name: next.name,
            phone: next.phone,
            city: next.city,
            gstin: next.gstin,
            isActive: next.isActive,
          },
          reason,
        },
        tx,
      );

      return next;
    });

    return serializePharmacy(updated);
  },

  async updateSubscription(
    superAdminId: string,
    pharmacyId: string,
    input: UpdateSubscriptionInput,
  ) {
    const before = await superAdminRepository.findPharmacyById(pharmacyId);
    if (!before) {
      throw new AppError(404, 'Pharmacy tenant not found');
    }

    const startsAt =
      input.subscriptionStartsAt !== undefined
        ? input.subscriptionStartsAt
          ? new Date(`${input.subscriptionStartsAt}T00:00:00.000Z`)
          : before.subscriptionStartsAt
        : before.subscriptionStartsAt;

    const endsAt =
      input.subscriptionEndsAt !== undefined
        ? input.subscriptionEndsAt
          ? new Date(`${input.subscriptionEndsAt}T23:59:59.000Z`)
          : null
        : before.subscriptionEndsAt;

    const updated = await prisma.$transaction(async (tx) => {
      const next = await superAdminRepository.updatePharmacy(
        pharmacyId,
        {
          subscriptionPlan: input.subscriptionPlan,
          subscriptionStatus: input.subscriptionStatus,
          subscriptionStartsAt: startsAt,
          subscriptionEndsAt: endsAt,
          ...(input.subscriptionNotes !== undefined
            ? { subscriptionNotes: input.subscriptionNotes }
            : {}),
        },
        tx,
      );

      await superAdminRepository.createAuditLog(
        {
          superAdminId,
          pharmacyId,
          entityType: 'PharmacySubscription',
          entityId: pharmacyId,
          action: 'UPDATE_SUBSCRIPTION',
          oldValues: {
            plan: before.subscriptionPlan,
            status: before.subscriptionStatus,
            endsAt: before.subscriptionEndsAt?.toISOString() ?? null,
          },
          newValues: {
            plan: next.subscriptionPlan,
            status: next.subscriptionStatus,
            endsAt: next.subscriptionEndsAt?.toISOString() ?? null,
            notes: next.subscriptionNotes,
          },
          reason: input.reason,
        },
        tx,
      );

      return next;
    });

    return serializePharmacy(updated);
  },

  async updateOwnerUser(
    superAdminId: string,
    pharmacyId: string,
    userId: string,
    input: UpdateOwnerUserInput,
  ) {
    const before = await superAdminRepository.findOwnerUserInPharmacy(
      pharmacyId,
      userId,
    );
    if (!before) {
      throw new AppError(404, 'Owner user not found in this pharmacy');
    }

    const { reason, ...fields } = input;
    return prisma.$transaction(async (tx) => {
      const updated = await superAdminRepository.updateOwnerUser(
        userId,
        pharmacyId,
        fields,
        tx,
      );

      const action =
        input.isActive !== undefined && input.isActive !== before.isActive
          ? input.isActive
            ? 'ACTIVATE_OWNER_USER'
            : 'DEACTIVATE_OWNER_USER'
          : 'UPDATE_OWNER_USER';

      await superAdminRepository.createAuditLog(
        {
          superAdminId,
          pharmacyId,
          entityType: 'User',
          entityId: userId,
          action,
          oldValues: {
            fullName: before.fullName,
            phone: before.phone,
            isActive: before.isActive,
          },
          newValues: {
            fullName: updated.fullName,
            phone: updated.phone,
            isActive: updated.isActive,
          },
          reason,
        },
        tx,
      );

      return updated;
    });
  },

  listAuditLogsPaginated(
    filters: { pharmacyId?: string },
    pagination: PaginationParams,
  ) {
    return runPaginatedQuery(
      () => superAdminRepository.countAuditLogs(filters),
      (skip, take) => superAdminRepository.listAuditLogs(filters, { skip, take }),
      pagination,
    );
  },
};
