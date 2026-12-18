import { IntegrationProvider, type Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { decryptJson, encryptJson, maskSecretValue } from '../../lib/crypto.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import {
  integrationsRepository,
  type IntegrationRecord,
} from './integrations.repository.js';
import type {
  TestCloudinaryInput,
  UpsertCloudinaryInput,
} from './integrations.schema.js';

const DEFAULT_CLOUDINARY_FOLDER = 'med-desk';

interface CloudinaryPublicConfig {
  cloudName?: string;
  folder?: string;
  uploadPreset?: string | null;
}

export interface CloudinarySecretPayload {
  apiKey: string;
  apiSecret: string;
}

export interface DecryptedCloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  folder: string;
  uploadPreset: string | null;
  isEnabled: boolean;
}

function asPublicConfig(value: Prisma.JsonValue | null | undefined): CloudinaryPublicConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const obj = value as Record<string, unknown>;
  return {
    cloudName: typeof obj.cloudName === 'string' ? obj.cloudName : undefined,
    folder: typeof obj.folder === 'string' ? obj.folder : undefined,
    uploadPreset: typeof obj.uploadPreset === 'string' ? obj.uploadPreset : null,
  };
}

function safeDecryptSecret(encryptedSecret: string | null): Partial<CloudinarySecretPayload> {
  if (!encryptedSecret) return {};
  try {
    return decryptJson<CloudinarySecretPayload>(encryptedSecret);
  } catch {
    return {};
  }
}

function serializeCloudinaryView(
  record: IntegrationRecord | null,
  includeDetails: boolean,
) {
  if (!record) {
    return {
      provider: IntegrationProvider.CLOUDINARY,
      isConfigured: false,
      isEnabled: false,
      cloudName: null,
      folder: DEFAULT_CLOUDINARY_FOLDER,
      uploadPreset: null,
      apiKeyMasked: null,
      hasApiSecret: false,
      lastTestedAt: null,
      lastTestStatus: null,
      lastTestMessage: null,
      updatedAt: null,
      configuredBy: null,
    };
  }

  const pub = asPublicConfig(record.publicConfig);
  const sec = includeDetails ? safeDecryptSecret(record.encryptedSecret) : {};

  return {
    provider: record.provider,
    isConfigured: Boolean(pub.cloudName && record.encryptedSecret),
    isEnabled: record.isEnabled,
    cloudName: includeDetails ? (pub.cloudName ?? null) : null,
    folder: includeDetails ? (pub.folder ?? DEFAULT_CLOUDINARY_FOLDER) : null,
    uploadPreset: includeDetails ? (pub.uploadPreset ?? null) : null,
    apiKeyMasked: includeDetails ? maskSecretValue(sec.apiKey) : null,
    hasApiSecret: Boolean(record.encryptedSecret),
    lastTestedAt: record.lastTestedAt ? record.lastTestedAt.toISOString() : null,
    lastTestStatus:
      record.lastTestStatus === 'CONNECTED' || record.lastTestStatus === 'FAILED'
        ? record.lastTestStatus
        : null,
    lastTestMessage: includeDetails ? record.lastTestMessage : null,
    updatedAt: record.updatedAt.toISOString(),
    configuredBy: includeDetails ? record.configuredBy : null,
  };
}

export const integrationsService = {
  async listIntegrations(pharmacyId: string, includeDetails: boolean) {
    const records = await integrationsRepository.findAllByPharmacy(pharmacyId);
    const cloudinary =
      records.find((r) => r.provider === IntegrationProvider.CLOUDINARY) ?? null;

    return {
      cloudinary: serializeCloudinaryView(cloudinary, includeDetails),
    };
  },

  async getCloudinaryConfig(pharmacyId: string) {
    const record = await integrationsRepository.findByProvider(
      pharmacyId,
      IntegrationProvider.CLOUDINARY,
    );
    return serializeCloudinaryView(record, true);
  },

  /**
   * Internal helper for downstream modules (such as Business Document Upload)
   * to obtain decrypted tenant-scoped Cloudinary credentials.
   */
  async getDecryptedCloudinaryCredentials(
    pharmacyId: string,
  ): Promise<DecryptedCloudinaryCredentials> {
    const record = await integrationsRepository.findByProvider(
      pharmacyId,
      IntegrationProvider.CLOUDINARY,
    );
    if (!record || !record.encryptedSecret) {
      throw new AppError(
        400,
        'Cloudinary integration is not configured for this pharmacy.',
      );
    }
    if (!record.isEnabled) {
      throw new AppError(
        400,
        'Cloudinary integration is currently disabled. Enable it in Integrations.',
      );
    }

    const pub = asPublicConfig(record.publicConfig);
    const sec = decryptJson<CloudinarySecretPayload>(record.encryptedSecret);
    if (!pub.cloudName || !sec.apiKey || !sec.apiSecret) {
      throw new AppError(400, 'Cloudinary integration credentials are incomplete.');
    }

    return {
      cloudName: pub.cloudName,
      apiKey: sec.apiKey,
      apiSecret: sec.apiSecret,
      folder: pub.folder ?? DEFAULT_CLOUDINARY_FOLDER,
      uploadPreset: pub.uploadPreset ?? null,
      isEnabled: record.isEnabled,
    };
  },

  async upsertCloudinary(
    pharmacyId: string,
    actorId: string,
    input: UpsertCloudinaryInput,
  ) {
    const existing = await integrationsRepository.findByProvider(
      pharmacyId,
      IntegrationProvider.CLOUDINARY,
    );
    const existingSecret = existing ? safeDecryptSecret(existing.encryptedSecret) : {};
    const existingPublic = existing ? asPublicConfig(existing.publicConfig) : {};

    const finalApiKey = input.apiKey ?? existingSecret.apiKey;
    const finalApiSecret = input.apiSecret ?? existingSecret.apiSecret;

    if (!finalApiKey) {
      throw new AppError(400, 'Cloudinary API Key is required.');
    }
    if (!finalApiSecret) {
      throw new AppError(400, 'Cloudinary API Secret is required.');
    }

    const publicConfig: CloudinaryPublicConfig = {
      cloudName: input.cloudName,
      folder: input.folder ?? existingPublic.folder ?? DEFAULT_CLOUDINARY_FOLDER,
      uploadPreset:
        input.uploadPreset === undefined
          ? (existingPublic.uploadPreset ?? null)
          : input.uploadPreset,
    };

    const credentialsChanged =
      existingPublic.cloudName !== publicConfig.cloudName ||
      Boolean(input.apiKey && input.apiKey !== existingSecret.apiKey) ||
      Boolean(input.apiSecret && input.apiSecret !== existingSecret.apiSecret);

    const encryptedSecret = encryptJson({
      apiKey: finalApiKey,
      apiSecret: finalApiSecret,
    } satisfies CloudinarySecretPayload);

    const saved = await prisma.$transaction(async (tx) => {
      const row = await integrationsRepository.upsertIntegration(
        {
          pharmacyId,
          provider: IntegrationProvider.CLOUDINARY,
          isEnabled: input.isEnabled,
          publicConfig: publicConfig as Prisma.InputJsonValue,
          encryptedSecret,
          configuredById: actorId,
          resetTestStatus: credentialsChanged,
        },
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'PharmacyIntegration',
          entityId: row.id,
          action: existing ? 'UPDATE_INTEGRATION' : 'CONFIGURE_INTEGRATION',
          performedById: actorId,
          oldValues: existing
            ? {
                provider: IntegrationProvider.CLOUDINARY,
                isEnabled: existing.isEnabled,
                cloudName: existingPublic.cloudName ?? null,
                folder: existingPublic.folder ?? null,
                apiKeyMasked: maskSecretValue(existingSecret.apiKey),
              }
            : undefined,
          newValues: {
            provider: IntegrationProvider.CLOUDINARY,
            isEnabled: row.isEnabled,
            cloudName: publicConfig.cloudName,
            folder: publicConfig.folder,
            uploadPreset: publicConfig.uploadPreset,
            apiKeyMasked: maskSecretValue(finalApiKey),
          },
        },
        tx,
      );

      return row;
    });

    return serializeCloudinaryView(saved, true);
  },

  async testCloudinaryConnection(
    pharmacyId: string,
    actorId: string,
    input: TestCloudinaryInput,
  ) {
    const existing = await integrationsRepository.findByProvider(
      pharmacyId,
      IntegrationProvider.CLOUDINARY,
    );
    const existingPublic = existing ? asPublicConfig(existing.publicConfig) : {};
    const existingSecret = existing ? safeDecryptSecret(existing.encryptedSecret) : {};

    const cloudName = input.cloudName ?? existingPublic.cloudName;
    const apiKey = input.apiKey ?? existingSecret.apiKey;
    const apiSecret = input.apiSecret ?? existingSecret.apiSecret;

    if (!cloudName || !apiKey || !apiSecret) {
      throw new AppError(
        400,
        'Provide Cloud Name, API Key, and API Secret (or save them first) to test the Cloudinary connection.',
      );
    }

    const testedAt = new Date();
    let status: 'CONNECTED' | 'FAILED' = 'FAILED';
    let message = 'Unable to reach Cloudinary API.';

    try {
      const auth = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/ping`,
        {
          method: 'GET',
          headers: {
            Authorization: `Basic ${auth}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(8000),
        },
      );

      if (response.ok) {
        status = 'CONNECTED';
        message = `Connected to Cloudinary cloud "${cloudName}".`;
      } else if (response.status === 401 || response.status === 403) {
        status = 'FAILED';
        message =
          'Authentication failed (401). Verify your Cloudinary API Key and API Secret.';
      } else if (response.status === 404) {
        status = 'FAILED';
        message = `Cloud name "${cloudName}" was not found on Cloudinary.`;
      } else {
        const text = await response.text().catch(() => '');
        status = 'FAILED';
        message = `Cloudinary returned HTTP ${response.status}${text ? `: ${text.slice(0, 120)}` : '.'}`;
      }
    } catch (err) {
      status = 'FAILED';
      message =
        err instanceof Error
          ? `Connection error: ${err.message}`
          : 'Network error while reaching Cloudinary.';
    }

    // Persist test status if testing the configured credentials of an existing integration
    const matchesSavedCloud =
      existing &&
      (!input.cloudName || input.cloudName === existingPublic.cloudName) &&
      !input.apiKey &&
      !input.apiSecret;

    if (matchesSavedCloud) {
      await prisma.$transaction(async (tx) => {
        await integrationsRepository.updateTestStatus(
          pharmacyId,
          IntegrationProvider.CLOUDINARY,
          {
            lastTestedAt: testedAt,
            lastTestStatus: status,
            lastTestMessage: message,
          },
          tx,
        );

        await auditRepository.create(
          {
            pharmacyId,
            entityType: 'PharmacyIntegration',
            entityId: existing.id,
            action: 'TEST_INTEGRATION',
            performedById: actorId,
            newValues: {
              provider: IntegrationProvider.CLOUDINARY,
              status,
              cloudName,
            },
          },
          tx,
        );
      });
    }

    return {
      ok: status === 'CONNECTED',
      status,
      message,
      cloudName,
      testedAt: testedAt.toISOString(),
    };
  },

  async disconnectCloudinary(pharmacyId: string, actorId: string) {
    const existing = await integrationsRepository.findByProvider(
      pharmacyId,
      IntegrationProvider.CLOUDINARY,
    );
    if (!existing) {
      throw new AppError(404, 'Cloudinary integration is not configured.');
    }

    const existingPublic = asPublicConfig(existing.publicConfig);

    await prisma.$transaction(async (tx) => {
      await integrationsRepository.deleteIntegration(
        pharmacyId,
        IntegrationProvider.CLOUDINARY,
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'PharmacyIntegration',
          entityId: existing.id,
          action: 'DISCONNECT_INTEGRATION',
          performedById: actorId,
          oldValues: {
            provider: IntegrationProvider.CLOUDINARY,
            cloudName: existingPublic.cloudName ?? null,
          },
        },
        tx,
      );
    });

    return serializeCloudinaryView(null, true);
  },
};
