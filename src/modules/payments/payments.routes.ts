import { Router } from 'express';
import { PaymentDirection } from '@prisma/client';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import {
  allocatePaymentSchema,
  paymentSchema,
  updatePaymentSchema,
} from './payments.schema.js';
import { paymentsService } from './payments.service.js';

export const paymentsRouter = Router();
paymentsRouter.use(authenticate);

paymentsRouter.get('/', async (req, res) => {
  const direction = req.query.direction as PaymentDirection | undefined;
  const unallocatedOnly = req.query.unallocatedOnly === 'true';
  const query = typeof req.query.q === 'string' ? req.query.q : undefined;
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await paymentsService.listPaginated(
      req.user!.pharmacyId,
      { direction, unallocatedOnly, query },
      pagination,
    );
    res.json(result);
    return;
  }
  const payments = await paymentsService.list(req.user!.pharmacyId, {
    direction,
    unallocatedOnly,
    query,
  });
  res.json(payments);
});

paymentsRouter.get('/open-invoices', async (req, res) => {
  const direction =
    req.query.direction === PaymentDirection.SUPPLIER_PAYMENT
      ? PaymentDirection.SUPPLIER_PAYMENT
      : PaymentDirection.CUSTOMER_RECEIPT;
  const partyId = typeof req.query.partyId === 'string' ? req.query.partyId : '';
  if (!partyId) {
    res.json([]);
    return;
  }
  const invoices = await paymentsService.listOpenInvoices(
    req.user!.pharmacyId,
    direction,
    partyId,
  );
  res.json(invoices);
});

paymentsRouter.post('/', validateBody(paymentSchema), async (req, res) => {
  const payment = await paymentsService.create(
    req.user!.pharmacyId,
    req.user!.userId,
    req.body,
  );
  res.status(201).json(payment);
});

paymentsRouter.post(
  '/:id/allocate',
  validateBody(allocatePaymentSchema),
  async (req, res) => {
    const updated = await paymentsService.allocate(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);

paymentsRouter.patch(
  '/:id',
  validateBody(updatePaymentSchema),
  async (req, res) => {
    const updated = await paymentsService.update(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);
