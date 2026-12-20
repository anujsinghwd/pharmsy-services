import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { customerSchema, updateCustomerSchema } from './customers.schema.js';
import { customersService } from './customers.service.js';

export const customersRouter = Router();
customersRouter.use(authenticate);

customersRouter.get('/pos-search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 10;
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.trunc(rawLimit), 25)) : 10;
  const customers = await customersService.listForPos(req.user!.pharmacyId, q, limit);
  res.json(customers);
});

customersRouter.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const includeInactive = req.query.includeInactive === 'true';
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await customersService.listPaginated(
      req.user!.pharmacyId,
      { query: q, includeInactive },
      pagination,
    );
    res.json(result);
    return;
  }
  const customers = await customersService.list(
    req.user!.pharmacyId,
    q,
    includeInactive,
  );
  res.json(customers);
});

customersRouter.post('/', validateBody(customerSchema), async (req, res) => {
  const customer = await customersService.create(
    req.user!.pharmacyId,
    req.user!.userId,
    req.body,
  );
  res.status(201).json(customer);
});

customersRouter.patch(
  '/:id',
  validateBody(updateCustomerSchema),
  async (req, res) => {
    const updated = await customersService.update(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);

customersRouter.get('/:id/ledger', async (req, res) => {
  const pagination = parsePaginationQuery(req.query);
  const tabRaw = typeof req.query.tab === 'string' ? req.query.tab : undefined;
  const tab =
    tabRaw === 'sales' || tabRaw === 'receipts' || tabRaw === 'statement'
      ? tabRaw
      : undefined;
  const ledger = await customersService.getLedger(
    req.user!.pharmacyId,
    String(req.params.id),
    pagination ? { tab, pagination } : undefined,
  );
  res.json(ledger);
});
