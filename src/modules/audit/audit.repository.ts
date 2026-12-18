import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

export interface AuditEntryInput {
  pharmacyId: string;
  entityType: string;
  entityId: string;
  action: string;
  performedById: string;
  oldValues?: Prisma.InputJsonValue;
  newValues?: Prisma.InputJsonValue;
  reason?: string;
}

export interface AuditFilterOptions {
  entityType?: string;
  entityId?: string;
  action?: string;
  userId?: string;
  from?: string;
  to?: string;
  q?: string;
  limit?: number;
  skip?: number;
  take?: number;
}

function startOfDay(value: string): Date {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function endOfDay(value: string): Date {
  const date = new Date(value);
  date.setHours(23, 59, 59, 999);
  return date;
}

function buildAuditWhere(
  pharmacyId: string,
  filters: AuditFilterOptions,
): Prisma.AuditLogWhereInput {
  const q = filters.q?.trim();
  const createdAtFilter: Prisma.DateTimeFilter = {};
  if (filters.from) createdAtFilter.gte = startOfDay(filters.from);
  if (filters.to) createdAtFilter.lte = endOfDay(filters.to);

  return {
    pharmacyId,
    ...(filters.entityType ? { entityType: filters.entityType } : {}),
    ...(filters.entityId ? { entityId: filters.entityId } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.userId ? { performedById: filters.userId } : {}),
    ...(filters.from || filters.to ? { createdAt: createdAtFilter } : {}),
    ...(q
      ? {
          OR: [
            { entityType: { contains: q, mode: 'insensitive' } },
            { entityId: { contains: q, mode: 'insensitive' } },
            { action: { contains: q, mode: 'insensitive' } },
            { reason: { contains: q, mode: 'insensitive' } },
            { performedBy: { fullName: { contains: q, mode: 'insensitive' } } },
            { performedBy: { username: { contains: q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
}

export const auditRepository = {
  create(entry: AuditEntryInput, db: DbClient = prisma) {
    return db.auditLog.create({
      data: {
        pharmacyId: entry.pharmacyId,
        entityType: entry.entityType,
        entityId: entry.entityId,
        action: entry.action,
        performedById: entry.performedById,
        oldValues: entry.oldValues,
        newValues: entry.newValues,
        reason: entry.reason,
      },
    });
  },

  findMany(
    pharmacyId: string,
    filters: AuditFilterOptions = {},
    db: DbClient = prisma,
  ) {
    return db.auditLog.findMany({
      where: buildAuditWhere(pharmacyId, filters),
      include: {
        performedBy: {
          select: { id: true, fullName: true, username: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      ...(filters.skip !== undefined ? { skip: filters.skip } : {}),
      take: filters.take ?? filters.limit ?? 200,
    });
  },

  countMany(
    pharmacyId: string,
    filters: AuditFilterOptions = {},
    db: DbClient = prisma,
  ) {
    return db.auditLog.count({ where: buildAuditWhere(pharmacyId, filters) });
  },
};
