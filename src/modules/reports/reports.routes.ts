import { Router } from 'express';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { authenticate } from '../../middleware/auth.js';
import { reportsService } from './reports.service.js';

export const reportsRouter = Router();
reportsRouter.use(authenticate);

reportsRouter.get('/sales', async (req, res) => {
  const from = typeof req.query.from === 'string' ? req.query.from : undefined;
  const to = typeof req.query.to === 'string' ? req.query.to : undefined;
  const customerId =
    typeof req.query.customerId === 'string' ? req.query.customerId : undefined;
  const medicineId =
    typeof req.query.medicineId === 'string' ? req.query.medicineId : undefined;
  const mode = req.query.mode === 'datewise' ? 'datewise' : 'daily';
  const pagination = parsePaginationQuery(req.query);
  const report = await reportsService.sales(req.user!.pharmacyId, {
    from,
    to,
    customerId,
    medicineId,
    mode,
    pagination,
  });
  res.json(report);
});

reportsRouter.get('/purchases', async (req, res) => {
  const from = typeof req.query.from === 'string' ? req.query.from : undefined;
  const to = typeof req.query.to === 'string' ? req.query.to : undefined;
  const supplierId =
    typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined;
  const medicineId =
    typeof req.query.medicineId === 'string' ? req.query.medicineId : undefined;
  const pagination = parsePaginationQuery(req.query);
  const rows = await reportsService.purchases(req.user!.pharmacyId, {
    from,
    to,
    supplierId,
    medicineId,
    pagination,
  });
  res.json(rows);
});

reportsRouter.get('/stock', async (req, res) => {
  const medicineId =
    typeof req.query.medicineId === 'string' ? req.query.medicineId : undefined;
  const pagination = parsePaginationQuery(req.query);
  const rows = await reportsService.currentStock(
    req.user!.pharmacyId,
    medicineId,
    pagination,
  );
  res.json(rows);
});

reportsRouter.get('/batches', async (req, res) => {
  const filterRaw = typeof req.query.filter === 'string' ? req.query.filter : 'all';
  const filter =
    filterRaw === 'near-expiry' || filterRaw === 'expired' ? filterRaw : 'all';
  const medicineId =
    typeof req.query.medicineId === 'string' ? req.query.medicineId : undefined;
  const pagination = parsePaginationQuery(req.query);
  const rows = await reportsService.batches(
    req.user!.pharmacyId,
    filter,
    medicineId,
    pagination,
  );
  res.json(rows);
});

reportsRouter.get('/movements', async (req, res) => {
  const from = typeof req.query.from === 'string' ? req.query.from : undefined;
  const to = typeof req.query.to === 'string' ? req.query.to : undefined;
  const medicineId =
    typeof req.query.medicineId === 'string' ? req.query.medicineId : undefined;
  const pagination = parsePaginationQuery(req.query);
  const rows = await reportsService.movements(req.user!.pharmacyId, {
    from,
    to,
    medicineId,
    pagination,
  });
  res.json(rows);
});

reportsRouter.get('/outstanding', async (req, res) => {
  const customerId =
    typeof req.query.customerId === 'string' ? req.query.customerId : undefined;
  const supplierId =
    typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined;
  const partyType =
    req.query.partyType === 'supplier' ? 'supplier' : 'customer';
  const pagination = parsePaginationQuery(req.query);
  const report = await reportsService.outstanding(req.user!.pharmacyId, {
    customerId,
    supplierId,
    partyType,
    pagination,
  });
  res.json(report);
});

reportsRouter.get('/cash', async (req, res) => {
  const from = typeof req.query.from === 'string' ? req.query.from : undefined;
  const to = typeof req.query.to === 'string' ? req.query.to : undefined;
  const pagination = parsePaginationQuery(req.query);
  const report = await reportsService.cashSummary(
    req.user!.pharmacyId,
    from,
    to,
    pagination,
  );
  res.json(report);
});
