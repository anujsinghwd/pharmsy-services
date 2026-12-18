import { IntegrationProvider, type Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

const integrationSelect = {
  id: true,
  pharmacyId: true,
  provider: true,
  isEnabled: true,
  publicConfig: true,
  encryptedSecret: true,
  lastTestedAt: true,
  lastTestStatus: true,
  lastTestMessage: true,
  configuredById: true,
  createdAt: true,
  updatedAt: true,
  configuredBy: {
    select: {
      id: true,
      fullName: true,
      username: true,
    },
  },
} satisfies Prisma.PharmacyIntegrationSelect;

export type IntegrationRecord = Prisma.PharmacyIntegrationGetPayload<{
  select: typeof integrationSelect;
}>;

export const integrationsRepository = {
  findAllByPharmacy(pharmacyId: string, db: DbClient = prisma) {
    return db.pharmacyIntegration.findMany({
      where: { pharmacyId },
      select: integrationSelect,
      orderBy: { provider: 'asc' },
    });
  },

  findByProvider(
    pharmacyId: string,
    provider: IntegrationProvider,
    db: DbClient = prisma,
  ) {
    return db.pharmacyIntegration.findUnique({
      where: {
        pharmacyId_provider: {
          pharmacyId,
          provider,
        },
      },
      select: integrationSelect,
    });
  },

  upsertIntegration(
    data: {
      pharmacyId: string;
      provider: IntegrationProvider;
      isEnabled: boolean;
      publicConfig: Prisma.InputJsonValue;
      encryptedSecret: string;
      configuredById: string;
      resetTestStatus?: boolean;
    },
    db: DbClient = prisma,
  ) {
    return db.pharmacyIntegration.upsert({
      where: {
        pharmacyId_provider: {
          pharmacyId: data.pharmacyId,
          provider: data.provider,
        },
      },
      create: {
        pharmacyId: data.pharmacyId,
        provider: data.provider,
        isEnabled: data.isEnabled,
        publicConfig: data.publicConfig,
        encryptedSecret: data.encryptedSecret,
        configuredById: data.configuredById,
      },
      update: {
        isEnabled: data.isEnabled,
        publicConfig: data.publicConfig,
        encryptedSecret: data.encryptedSecret,
        configuredById: data.configuredById,
        ...(data.resetTestStatus
          ? {
              lastTestedAt: null,
              lastTestStatus: null,
              lastTestMessage: null,
            }
          : {}),
      },
      select: integrationSelect,
    });
  },

  updateTestStatus(
    pharmacyId: string,
    provider: IntegrationProvider,
    result: {
      lastTestedAt: Date;
      lastTestStatus: 'CONNECTED' | 'FAILED';
      lastTestMessage: string;
    },
    db: DbClient = prisma,
  ) {
    return db.pharmacyIntegration.update({
      where: {
        pharmacyId_provider: {
          pharmacyId,
          provider,
        },
      },
      data: result,
      select: integrationSelect,
    });
  },

  deleteIntegration(
    pharmacyId: string,
    provider: IntegrationProvider,
    db: DbClient = prisma,
  ) {
    return db.pharmacyIntegration.delete({
      where: {
        pharmacyId_provider: {
          pharmacyId,
          provider,
        },
      },
    });
  },
};
