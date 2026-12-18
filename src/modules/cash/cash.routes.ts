import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { closeCashSchema } from './cash.schema.js';
import { cashService } from './cash.service.js';

export const cashRouter = Router();
cashRouter.use(authenticate);

cashRouter.get('/daily', async (req, res) => {
  const date = typeof req.query.date === 'string' ? req.query.date : undefined;
  const summary = await cashService.getDailySummary(req.user!.pharmacyId, date);
  res.json(summary);
});

cashRouter.get('/history', async (req, res) => {
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await cashService.listHistoryPaginated(
      req.user!.pharmacyId,
      pagination,
    );
    res.json(result);
    return;
  }
  const history = await cashService.listHistory(req.user!.pharmacyId);
  res.json(history);
});

cashRouter.post('/close', validateBody(closeCashSchema), async (req, res) => {
  const closed = await cashService.closeRegister(
    req.user!.pharmacyId,
    req.user!.userId,
    req.body,
  );
  res.json(closed);
});
