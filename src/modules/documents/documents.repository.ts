import { DocumentCategory, type Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

const documentSelect = {
  id: true,
  pharmacyId: true,
  title: true,
  category: true,
  documentNumber: true,
  issuingAuthority: true,
  holderName: true,
  issueDate: true,
  expiryDate: true,
  reminderDays: true,
  notes: true,
  fileName: true,
  mimeType: true,
  fileSizeBytes: true,
  cloudinaryPublicId: true,
  cloudinaryUrl: true,
  cloudinaryResourceType: true,
  cloudinaryFormat: true,
  uploadedById: true,
  uploadedBy: {
    select: {
      id: true,
      fullName: true,
      username: true,
    },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BusinessDocumentSelect;

export type BusinessDocumentRecord = Prisma.BusinessDocumentGetPayload<{
  select: typeof documentSelect;
}>;

export interface DocumentListFilter {
  q?: string;
  category?: DocumentCategory;
}

export const documentsRepository = {
  findManyByPharmacy(
    pharmacyId: string,
    filter: DocumentListFilter = {},
    db: DbClient = prisma,
  ) {
    const q = filter.q?.trim();
    return db.businessDocument.findMany({
      where: {
        pharmacyId,
        ...(filter.category ? { category: filter.category } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: 'insensitive' } },
                { documentNumber: { contains: q, mode: 'insensitive' } },
                { issuingAuthority: { contains: q, mode: 'insensitive' } },
                { holderName: { contains: q, mode: 'insensitive' } },
                { fileName: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: documentSelect,
      orderBy: [{ expiryDate: 'asc' }, { createdAt: 'desc' }],
    });
  },

  findByIdInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.businessDocument.findFirst({
      where: { id, pharmacyId },
      select: documentSelect,
    });
  },

  create(
    data: {
      pharmacyId: string;
      title: string;
      category: DocumentCategory;
      documentNumber?: string | null;
      issuingAuthority?: string | null;
      holderName?: string | null;
      issueDate?: Date | null;
      expiryDate?: Date | null;
      reminderDays: number;
      notes?: string | null;
      fileName: string;
      mimeType: string;
      fileSizeBytes: number;
      cloudinaryPublicId: string;
      cloudinaryUrl: string;
      cloudinaryResourceType: string;
      cloudinaryFormat?: string | null;
      uploadedById: string;
    },
    db: DbClient = prisma,
  ) {
    return db.businessDocument.create({
      data,
      select: documentSelect,
    });
  },

  update(
    id: string,
    pharmacyId: string,
    data: Prisma.BusinessDocumentUpdateInput,
    db: DbClient = prisma,
  ) {
    return db.businessDocument.update({
      where: { id, pharmacyId },
      data,
      select: documentSelect,
    });
  },

  delete(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.businessDocument.delete({
      where: { id, pharmacyId },
      select: { id: true, title: true, category: true, cloudinaryPublicId: true, cloudinaryResourceType: true },
    });
  },
};
