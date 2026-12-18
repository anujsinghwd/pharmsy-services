import {
  auditRepository,
  type AuditEntryInput,
  type AuditFilterOptions,
} from './audit.repository.js';
import type { DbClient } from '../../db/prisma.js';
import { runPaginatedQuery, type PaginationParams } from '../../lib/pagination.js';

export const auditService = {
  record(entry: AuditEntryInput, db?: DbClient) {
    return auditRepository.create(entry, db);
  },

  list(pharmacyId: string, filtersOrEntityType?: string | AuditFilterOptions) {
    const filters: AuditFilterOptions =
      typeof filtersOrEntityType === 'string'
        ? { entityType: filtersOrEntityType }
        : (filtersOrEntityType ?? {});
    return auditRepository.findMany(pharmacyId, filters);
  },

  listPaginated(
    pharmacyId: string,
    filters: AuditFilterOptions,
    pagination: PaginationParams,
  ) {
    return runPaginatedQuery(
      () => auditRepository.countMany(pharmacyId, filters),
      (skip, take) => auditRepository.findMany(pharmacyId, { ...filters, skip, take }),
      pagination,
    );
  },
};
