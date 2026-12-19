import type { DocumentCategory, Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { paginateArray, type PaginationParams } from '../../lib/pagination.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { integrationsService } from '../integrations/integrations.service.js';
import {
  decodeAndValidateDocumentFile,
  deleteFromCloudinary,
  uploadToCloudinary,
} from './cloudinary.client.js';
import {
  documentsRepository,
  type BusinessDocumentRecord,
} from './documents.repository.js';
import type {
  CreateDocumentInput,
  UpdateDocumentInput,
} from './documents.schema.js';

export type DocumentExpiryStatus =
  | 'EXPIRED'
  | 'EXPIRING_SOON'
  | 'VALID'
  | 'NO_EXPIRY';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function todayUtcDateOnly(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function toUtcDateOnly(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function parseDateOnly(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return new Date(`${value}T00:00:00.000Z`);
}

function formatDateOnly(value: Date | null): string | null {
  if (!value) return null;
  return value.toISOString().slice(0, 10);
}

function computeExpiryMeta(doc: BusinessDocumentRecord, today: Date) {
  if (!doc.expiryDate) {
    return {
      expiryStatus: 'NO_EXPIRY' as DocumentExpiryStatus,
      daysRemaining: null as number | null,
    };
  }
  const expDay = toUtcDateOnly(doc.expiryDate);
  const diffDays = Math.round((expDay.getTime() - today.getTime()) / MS_PER_DAY);
  if (diffDays < 0) {
    return {
      expiryStatus: 'EXPIRED' as DocumentExpiryStatus,
      daysRemaining: diffDays,
    };
  }
  if (diffDays <= doc.reminderDays) {
    return {
      expiryStatus: 'EXPIRING_SOON' as DocumentExpiryStatus,
      daysRemaining: diffDays,
    };
  }
  return {
    expiryStatus: 'VALID' as DocumentExpiryStatus,
    daysRemaining: diffDays,
  };
}

function serializeDocument(doc: BusinessDocumentRecord, today = todayUtcDateOnly()) {
  const { expiryStatus, daysRemaining } = computeExpiryMeta(doc, today);
  return {
    id: doc.id,
    title: doc.title,
    category: doc.category,
    documentNumber: doc.documentNumber,
    issuingAuthority: doc.issuingAuthority,
    holderName: doc.holderName,
    issueDate: formatDateOnly(doc.issueDate),
    expiryDate: formatDateOnly(doc.expiryDate),
    reminderDays: doc.reminderDays,
    notes: doc.notes,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    fileSizeBytes: doc.fileSizeBytes,
    cloudinaryPublicId: doc.cloudinaryPublicId,
    cloudinaryUrl: doc.cloudinaryUrl,
    cloudinaryResourceType: doc.cloudinaryResourceType,
    cloudinaryFormat: doc.cloudinaryFormat,
    expiryStatus,
    daysRemaining,
    uploadedBy: doc.uploadedBy,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export const documentsService = {
  async listDocuments(
    pharmacyId: string,
    filters: {
      q?: string;
      category?: DocumentCategory;
      expiryStatus?: DocumentExpiryStatus;
    },
    pagination?: PaginationParams | null,
  ) {
    const today = todayUtcDateOnly();
    const rows = await documentsRepository.findManyByPharmacy(pharmacyId, {
      q: filters.q,
      category: filters.category,
    });

    const serialized = rows.map((row) => serializeDocument(row, today));

    const summary = {
      total: serialized.length,
      expired: 0,
      expiringSoon: 0,
      valid: 0,
      noExpiry: 0,
    };
    for (const item of serialized) {
      if (item.expiryStatus === 'EXPIRED') summary.expired += 1;
      else if (item.expiryStatus === 'EXPIRING_SOON') summary.expiringSoon += 1;
      else if (item.expiryStatus === 'VALID') summary.valid += 1;
      else summary.noExpiry += 1;
    }

    const filtered = filters.expiryStatus
      ? serialized.filter((item) => item.expiryStatus === filters.expiryStatus)
      : serialized;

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

  async getExpiryAlerts(pharmacyId: string) {
    const today = todayUtcDateOnly();
    const rows = await documentsRepository.findManyByPharmacy(pharmacyId);
    const serialized = rows.map((row) => serializeDocument(row, today));

    const expiredDocuments = serialized.filter((d) => d.expiryStatus === 'EXPIRED');
    const expiringSoonDocuments = serialized.filter(
      (d) => d.expiryStatus === 'EXPIRING_SOON',
    );

    return {
      counts: {
        expired: expiredDocuments.length,
        expiringSoon: expiringSoonDocuments.length,
        total: expiredDocuments.length + expiringSoonDocuments.length,
      },
      expiredDocuments,
      expiringSoonDocuments,
    };
  },

  async getById(pharmacyId: string, id: string) {
    const doc = await documentsRepository.findByIdInPharmacy(id, pharmacyId);
    if (!doc) {
      throw new AppError(404, 'Business document not found.');
    }
    return serializeDocument(doc);
  },

  async uploadDocument(
    pharmacyId: string,
    actorId: string,
    input: CreateDocumentInput,
  ) {
    const validatedFile = decodeAndValidateDocumentFile(
      input.fileBase64,
      input.mimeType,
    );
    const credentials =
      await integrationsService.getDecryptedCloudinaryCredentials(pharmacyId);

    const uploaded = await uploadToCloudinary(
      credentials,
      pharmacyId,
      validatedFile,
      input.fileName,
    );

    try {
      const created = await prisma.$transaction(async (tx) => {
        const doc = await documentsRepository.create(
          {
            pharmacyId,
            title: input.title,
            category: input.category,
            documentNumber: input.documentNumber ?? null,
            issuingAuthority: input.issuingAuthority ?? null,
            holderName: input.holderName ?? null,
            issueDate: parseDateOnly(input.issueDate) ?? null,
            expiryDate: parseDateOnly(input.expiryDate) ?? null,
            reminderDays: input.reminderDays,
            notes: input.notes ?? null,
            fileName: input.fileName,
            mimeType: input.mimeType,
            fileSizeBytes: validatedFile.fileSizeBytes,
            cloudinaryPublicId: uploaded.publicId,
            cloudinaryUrl: uploaded.secureUrl,
            cloudinaryResourceType: uploaded.resourceType,
            cloudinaryFormat: uploaded.format,
            uploadedById: actorId,
          },
          tx,
        );

        await auditRepository.create(
          {
            pharmacyId,
            entityType: 'BusinessDocument',
            entityId: doc.id,
            action: 'UPLOAD_DOCUMENT',
            performedById: actorId,
            newValues: {
              title: doc.title,
              category: doc.category,
              documentNumber: doc.documentNumber,
              issueDate: formatDateOnly(doc.issueDate),
              expiryDate: formatDateOnly(doc.expiryDate),
              fileName: doc.fileName,
              fileSizeBytes: doc.fileSizeBytes,
            },
          },
          tx,
        );

        return doc;
      });

      return serializeDocument(created);
    } catch (err) {
      await deleteFromCloudinary(
        credentials,
        uploaded.publicId,
        uploaded.resourceType,
      );
      throw err;
    }
  },

  async updateDocument(
    pharmacyId: string,
    actorId: string,
    id: string,
    input: UpdateDocumentInput,
  ) {
    const existing = await documentsRepository.findByIdInPharmacy(id, pharmacyId);
    if (!existing) {
      throw new AppError(404, 'Business document not found.');
    }

    const nextIssueDate =
      input.issueDate === undefined
        ? formatDateOnly(existing.issueDate)
        : input.issueDate;
    const nextExpiryDate =
      input.expiryDate === undefined
        ? formatDateOnly(existing.expiryDate)
        : input.expiryDate;

    if (nextIssueDate && nextExpiryDate && nextExpiryDate < nextIssueDate) {
      throw new AppError(400, 'Expiry date cannot be earlier than issue date.');
    }

    let replacementUpload: {
      fileName: string;
      mimeType: string;
      fileSizeBytes: number;
      cloudinaryPublicId: string;
      cloudinaryUrl: string;
      cloudinaryResourceType: string;
      cloudinaryFormat: string | null;
    } | null = null;
    let credentialsForCleanup:
      | Awaited<ReturnType<typeof integrationsService.getDecryptedCloudinaryCredentials>>
      | null = null;

    if (input.fileBase64 && input.mimeType && input.fileName) {
      const validatedFile = decodeAndValidateDocumentFile(
        input.fileBase64,
        input.mimeType,
      );
      const credentials =
        await integrationsService.getDecryptedCloudinaryCredentials(pharmacyId);
      credentialsForCleanup = credentials;
      const uploaded = await uploadToCloudinary(
        credentials,
        pharmacyId,
        validatedFile,
        input.fileName,
      );
      replacementUpload = {
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSizeBytes: validatedFile.fileSizeBytes,
        cloudinaryPublicId: uploaded.publicId,
        cloudinaryUrl: uploaded.secureUrl,
        cloudinaryResourceType: uploaded.resourceType,
        cloudinaryFormat: uploaded.format,
      };
    }

    const updateData: Prisma.BusinessDocumentUpdateInput = {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.documentNumber !== undefined
        ? { documentNumber: input.documentNumber }
        : {}),
      ...(input.issuingAuthority !== undefined
        ? { issuingAuthority: input.issuingAuthority }
        : {}),
      ...(input.holderName !== undefined ? { holderName: input.holderName } : {}),
      ...(input.issueDate !== undefined
        ? { issueDate: parseDateOnly(input.issueDate) ?? null }
        : {}),
      ...(input.expiryDate !== undefined
        ? { expiryDate: parseDateOnly(input.expiryDate) ?? null }
        : {}),
      ...(input.reminderDays !== undefined
        ? { reminderDays: input.reminderDays }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(replacementUpload ?? {}),
    };

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const doc = await documentsRepository.update(id, pharmacyId, updateData, tx);

        await auditRepository.create(
          {
            pharmacyId,
            entityType: 'BusinessDocument',
            entityId: doc.id,
            action: 'UPDATE_DOCUMENT',
            performedById: actorId,
            oldValues: {
              title: existing.title,
              category: existing.category,
              documentNumber: existing.documentNumber,
              issueDate: formatDateOnly(existing.issueDate),
              expiryDate: formatDateOnly(existing.expiryDate),
              fileName: existing.fileName,
            },
            newValues: {
              title: doc.title,
              category: doc.category,
              documentNumber: doc.documentNumber,
              issueDate: formatDateOnly(doc.issueDate),
              expiryDate: formatDateOnly(doc.expiryDate),
              fileName: doc.fileName,
            },
          },
          tx,
        );

        return doc;
      });

      if (replacementUpload && credentialsForCleanup) {
        await deleteFromCloudinary(
          credentialsForCleanup,
          existing.cloudinaryPublicId,
          existing.cloudinaryResourceType,
        );
      }

      return serializeDocument(updated);
    } catch (err) {
      if (replacementUpload && credentialsForCleanup) {
        await deleteFromCloudinary(
          credentialsForCleanup,
          replacementUpload.cloudinaryPublicId,
          replacementUpload.cloudinaryResourceType,
        );
      }
      throw err;
    }
  },

  async deleteDocument(pharmacyId: string, actorId: string, id: string) {
    const existing = await documentsRepository.findByIdInPharmacy(id, pharmacyId);
    if (!existing) {
      throw new AppError(404, 'Business document not found.');
    }

    // Attempt Cloudinary cleanup if integration is configured
    try {
      const credentials =
        await integrationsService.getDecryptedCloudinaryCredentials(pharmacyId);
      await deleteFromCloudinary(
        credentials,
        existing.cloudinaryPublicId,
        existing.cloudinaryResourceType,
      );
    } catch {
      // Allow deleting metadata record even if Cloudinary integration was disconnected/disabled
    }

    await prisma.$transaction(async (tx) => {
      await documentsRepository.delete(id, pharmacyId, tx);
      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'BusinessDocument',
          entityId: existing.id,
          action: 'DELETE_DOCUMENT',
          performedById: actorId,
          oldValues: {
            title: existing.title,
            category: existing.category,
            documentNumber: existing.documentNumber,
            fileName: existing.fileName,
          },
        },
        tx,
      );
    });

    return { deleted: true, id: existing.id };
  },
};
