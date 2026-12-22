import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import {
  createPurchaseSchema,
  purchaseReturnSchema,
  updatePurchaseSchema,
} from './purchases.schema.js';
import { scanPurchaseBillSchema } from './purchaseScan.schema.js';
import { purchaseScanService } from './purchaseScan.service.js';
import { purchasesService } from './purchases.service.js';

export const purchasesRouter = Router();
purchasesRouter.use(authenticate);

purchasesRouter.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const supplierId =
    typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined;
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await purchasesService.listPaginated(
      req.user!.pharmacyId,
      { query: q, supplierId },
      pagination,
    );
    res.json(result);
    return;
  }
  const purchases = await purchasesService.list(
    req.user!.pharmacyId,
    q,
    supplierId,
  );
  res.json(purchases);
});

purchasesRouter.get('/summary', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const supplierId =
    typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined;
  const pagination = parsePaginationQuery(req.query) ?? {
    page: 1,
    pageSize: 15,
  };
  const result = await purchasesService.listSummaryPaginated(
    req.user!.pharmacyId,
    { query: q, supplierId },
    pagination,
  );
  res.json(result);
});

purchasesRouter.get('/returns', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await purchasesService.listReturnsPaginated(
      req.user!.pharmacyId,
      q,
      pagination,
    );
    res.json(result);
    return;
  }
  const returns = await purchasesService.listReturns(req.user!.pharmacyId, q);
  res.json(returns);
});

purchasesRouter.get('/scan/health', async (_req, res) => {
  const status = await purchaseScanService.getHealth();
  res.json(status);
});

purchasesRouter.post(
  '/scan',
  requireRoles(UserRole.OWNER, UserRole.STOCK_MANAGER, UserRole.PHARMACIST),
  validateBody(scanPurchaseBillSchema),
  async (req, res) => {
    const result = await purchaseScanService.scanAndMatch(
      req.user!.pharmacyId,
      req.body,
    );
    res.json(result);
  },
);

purchasesRouter.get('/:id', async (req, res) => {
  const purchase = await purchasesService.getById(
    req.user!.pharmacyId,
    String(req.params.id),
  );
  res.json(purchase);
});

purchasesRouter.post(
  '/',
  requireRoles(UserRole.OWNER, UserRole.STOCK_MANAGER, UserRole.PHARMACIST),
  validateBody(createPurchaseSchema),
  async (req, res) => {
    const result = await purchasesService.create(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    if (result.status === 'duplicate_warning') {
      res.status(409).json({
        warning: result.warning,
        message: result.message,
      });
      return;
    }
    res.status(201).json(result.invoice);
  },
);

purchasesRouter.patch(
  '/:id',
  requireRoles(UserRole.OWNER, UserRole.STOCK_MANAGER, UserRole.PHARMACIST),
  validateBody(updatePurchaseSchema),
  async (req, res) => {
    const updated = await purchasesService.update(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);

purchasesRouter.post(
  '/returns',
  requireRoles(UserRole.OWNER, UserRole.STOCK_MANAGER, UserRole.PHARMACIST),
  validateBody(purchaseReturnSchema),
  async (req, res) => {
    const purchaseReturn = await purchasesService.createReturn(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.status(201).json(purchaseReturn);
  },
);
