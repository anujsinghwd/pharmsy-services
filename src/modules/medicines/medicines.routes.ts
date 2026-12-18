import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import {
  bulkImportSchema,
  medicineSchema,
  updateMedicineSchema,
} from './medicines.schema.js';
import { medicinesService } from './medicines.service.js';

export const medicinesRouter = Router();
medicinesRouter.use(authenticate);

medicinesRouter.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const includeInactive = req.query.includeInactive === 'true';
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await medicinesService.listPaginated(
      req.user!.pharmacyId,
      { query: q, includeInactive },
      pagination,
    );
    res.json(result);
    return;
  }
  const medicines = await medicinesService.list(
    req.user!.pharmacyId,
    q,
    includeInactive,
  );
  res.json(medicines);
});

medicinesRouter.get('/:id', async (req, res) => {
  const medicine = await medicinesService.getById(
    req.user!.pharmacyId,
    String(req.params.id),
  );
  res.json(medicine);
});

medicinesRouter.post(
  '/',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST, UserRole.STOCK_MANAGER),
  validateBody(medicineSchema),
  async (req, res) => {
    const medicine = await medicinesService.create(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.status(201).json(medicine);
  },
);

medicinesRouter.patch(
  '/:id',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST, UserRole.STOCK_MANAGER),
  validateBody(updateMedicineSchema),
  async (req, res) => {
    const updated = await medicinesService.update(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);

medicinesRouter.post(
  '/import',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST, UserRole.STOCK_MANAGER),
  validateBody(bulkImportSchema),
  async (req, res) => {
    const result = await medicinesService.bulkImport(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.status(result.dryRun ? 200 : 201).json(result);
  },
);
