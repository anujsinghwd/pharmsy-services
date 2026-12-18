import { Router } from 'express';
import { InvoiceStatus, UserRole } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import {
  cancelSaleSchema,
  createSaleSchema,
  salesReturnSchema,
  updateSaleSchema,
} from './sales.schema.js';
import { salesService } from './sales.service.js';

export const salesRouter = Router();
salesRouter.use(authenticate);

salesRouter.get('/suggest-batch/:medicineId', async (req, res) => {
  const suggestion = await salesService.suggestBatch(
    req.user!.pharmacyId,
    String(req.params.medicineId),
  );
  res.json(suggestion);
});

salesRouter.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const statusRaw = typeof req.query.status === 'string' ? req.query.status : undefined;
  const status =
    statusRaw === InvoiceStatus.FINALIZED || statusRaw === InvoiceStatus.CANCELLED
      ? statusRaw
      : undefined;
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await salesService.listPaginated(
      req.user!.pharmacyId,
      { query: q, status },
      pagination,
    );
    res.json(result);
    return;
  }
  const sales = await salesService.list(req.user!.pharmacyId, q, status);
  res.json(sales);
});

salesRouter.get('/returns', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await salesService.listReturnsPaginated(
      req.user!.pharmacyId,
      q,
      pagination,
    );
    res.json(result);
    return;
  }
  const returns = await salesService.listReturns(req.user!.pharmacyId, q);
  res.json(returns);
});

salesRouter.get('/:id', async (req, res) => {
  const sale = await salesService.getById(
    req.user!.pharmacyId,
    String(req.params.id),
  );
  res.json(sale);
});

salesRouter.post('/', validateBody(createSaleSchema), async (req, res) => {
  const invoice = await salesService.create(
    req.user!.pharmacyId,
    req.user!.userId,
    req.body,
  );
  res.status(201).json(invoice);
});

salesRouter.post('/returns', validateBody(salesReturnSchema), async (req, res) => {
  const salesReturn = await salesService.createReturn(
    req.user!.pharmacyId,
    req.user!.userId,
    req.body,
  );
  res.status(201).json(salesReturn);
});

salesRouter.post(
  '/:id/cancel',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST),
  validateBody(cancelSaleSchema),
  async (req, res) => {
    const cancelled = await salesService.cancel(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
      req.body,
    );
    res.json(cancelled);
  },
);

salesRouter.patch(
  '/:id',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST),
  validateBody(updateSaleSchema),
  async (req, res) => {
    const updated = await salesService.update(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);
