import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { auditQuerySchema } from './audit.schema.js';
import { auditService } from './audit.service.js';

export const auditRouter = Router();
auditRouter.use(authenticate, requireRoles(UserRole.OWNER, UserRole.PHARMACIST));

auditRouter.get('/', async (req, res) => {
  const parsed = auditQuerySchema.parse(req.query);
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await auditService.listPaginated(
      req.user!.pharmacyId,
      parsed,
      pagination,
    );
    res.json(result);
    return;
  }
  const logs = await auditService.list(req.user!.pharmacyId, parsed);
  res.json(logs);
});
