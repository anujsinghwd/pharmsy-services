import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import {
  adjustmentSchema,
  openingStockImportSchema,
  openingStockSchema,
} from './inventory.schema.js';
import { inventoryService } from './inventory.service.js';

export const inventoryRouter = Router();
inventoryRouter.use(authenticate);

inventoryRouter.get('/alerts', async (req, res) => {
  const alerts = await inventoryService.getStockAlerts(req.user!.pharmacyId);
  res.json(alerts);
});

inventoryRouter.get('/batches', async (req, res) => {
  const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
  const query = typeof req.query.q === 'string' ? req.query.q : undefined;
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await inventoryService.listBatchesPaginated(
      req.user!.pharmacyId,
      filter,
      query,
      pagination,
    );
    res.json(result);
    return;
  }
  const batches = await inventoryService.listBatches(
    req.user!.pharmacyId,
    filter,
    query,
  );
  res.json(batches);
});

inventoryRouter.get('/medicines', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q : undefined;
  const lowStockOnly = req.query.lowStockOnly === 'true';
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await inventoryService.listMedicineWiseStockPaginated(
      req.user!.pharmacyId,
      { query, lowStockOnly },
      pagination,
    );
    res.json(result);
    return;
  }
  const summary = await inventoryService.listMedicineWiseStock(
    req.user!.pharmacyId,
    { query, lowStockOnly },
  );
  res.json(summary);
});

inventoryRouter.get('/movements', async (req, res) => {
  const medicineId =
    typeof req.query.medicineId === 'string' ? req.query.medicineId : undefined;
  const batchId =
    typeof req.query.batchId === 'string' ? req.query.batchId : undefined;
  const typeFilter =
    typeof req.query.type === 'string' ? req.query.type : undefined;
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await inventoryService.listMovementsPaginated(
      req.user!.pharmacyId,
      { medicineId, batchId, typeFilter },
      pagination,
    );
    res.json(result);
    return;
  }
  const movements = await inventoryService.listMovements(req.user!.pharmacyId, {
    medicineId,
    batchId,
    typeFilter,
  });
  res.json(movements);
});

inventoryRouter.post(
  '/adjustments',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST, UserRole.STOCK_MANAGER),
  validateBody(adjustmentSchema),
  async (req, res) => {
    const updated = await inventoryService.adjustStock(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.json(updated);
  },
);

inventoryRouter.get(
  '/opening-stock/medicines',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST, UserRole.STOCK_MANAGER),
  async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(Math.trunc(rawLimit), 25))
      : 15;
    const medicines = await inventoryService.searchOpeningStockMedicines(
      req.user!.pharmacyId,
      query,
      limit,
    );
    res.json(medicines);
  },
);

inventoryRouter.post(
  '/opening-stock',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST, UserRole.STOCK_MANAGER),
  validateBody(openingStockSchema),
  async (req, res) => {
    const result = await inventoryService.addOpeningStock(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.status(201).json(result);
  },
);

inventoryRouter.post(
  '/opening-stock/import',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST, UserRole.STOCK_MANAGER),
  validateBody(openingStockImportSchema),
  async (req, res) => {
    const result = await inventoryService.importOpeningStock(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.status(req.body.dryRun ? 200 : 201).json(result);
  },
);
