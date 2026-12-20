import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { supplierSchema, updateSupplierSchema } from './suppliers.schema.js';
import { suppliersService } from './suppliers.service.js';

export const suppliersRouter = Router();
suppliersRouter.use(authenticate);

suppliersRouter.get('/options', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const minimal = req.query.minimal === 'true';
  const rawLimit =
    typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
  const limit =
    rawLimit !== undefined && Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(Math.trunc(rawLimit), 100))
      : undefined;
  const suppliers = await suppliersService.listOptions(req.user!.pharmacyId, {
    query: q,
    minimal,
    limit,
  });
  res.json(suppliers);
});

suppliersRouter.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const includeInactive = req.query.includeInactive === 'true';
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await suppliersService.listPaginated(
      req.user!.pharmacyId,
      { query: q, includeInactive },
      pagination,
    );
    res.json(result);
    return;
  }
  const suppliers = await suppliersService.list(
    req.user!.pharmacyId,
    q,
    includeInactive,
  );
  res.json(suppliers);
});

suppliersRouter.post(
  '/',
  requireRoles(UserRole.OWNER, UserRole.STOCK_MANAGER, UserRole.PHARMACIST),
  validateBody(supplierSchema),
  async (req, res) => {
    const supplier = await suppliersService.create(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.status(201).json(supplier);
  },
);

suppliersRouter.patch(
  '/:id',
  requireRoles(UserRole.OWNER, UserRole.STOCK_MANAGER, UserRole.PHARMACIST),
  validateBody(updateSupplierSchema),
  async (req, res) => {
    const updated = await suppliersService.update(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);

suppliersRouter.get('/:id/ledger', async (req, res) => {
  const pagination = parsePaginationQuery(req.query);
  const tabRaw = typeof req.query.tab === 'string' ? req.query.tab : undefined;
  const tab =
    tabRaw === 'purchases' || tabRaw === 'payments' || tabRaw === 'statement'
      ? tabRaw
      : undefined;
  const ledger = await suppliersService.getLedger(
    req.user!.pharmacyId,
    String(req.params.id),
    pagination ? { tab, pagination } : undefined,
  );
  res.json(ledger);
});
