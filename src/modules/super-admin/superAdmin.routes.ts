import { Router } from 'express';
import { parsePaginationQuery } from '../../lib/pagination.js';
import type { EffectiveSubscriptionStatus } from '../../lib/subscription.js';
import { authenticateSuperAdmin } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import {
  updateOwnerUserSchema,
  updatePharmacyBySuperAdminSchema,
  updateSubscriptionSchema,
} from './superAdmin.schema.js';
import { superAdminService } from './superAdmin.service.js';

export const superAdminRouter = Router();

superAdminRouter.use(authenticateSuperAdmin);

const VALID_SUB_STATUSES = new Set<EffectiveSubscriptionStatus>([
  'TRIAL',
  'ACTIVE',
  'EXPIRING_SOON',
  'EXPIRED',
  'SUSPENDED',
]);

superAdminRouter.get('/pharmacies', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const rawActive =
    typeof req.query.isActive === 'string' ? req.query.isActive : undefined;
  const isActive =
    rawActive === 'true' ? true : rawActive === 'false' ? false : undefined;
  const rawSub =
    typeof req.query.subscriptionStatus === 'string'
      ? req.query.subscriptionStatus
      : undefined;
  const subscriptionStatus =
    rawSub && VALID_SUB_STATUSES.has(rawSub as EffectiveSubscriptionStatus)
      ? (rawSub as EffectiveSubscriptionStatus)
      : undefined;

  const pagination = parsePaginationQuery(req.query);
  const result = await superAdminService.listPharmacies(
    { q, isActive, subscriptionStatus },
    pagination,
  );
  res.json(result);
});

superAdminRouter.get('/pharmacies/:id', async (req, res) => {
  const pharmacy = await superAdminService.getPharmacy(String(req.params.id));
  res.json(pharmacy);
});

superAdminRouter.patch(
  '/pharmacies/:id',
  validateBody(updatePharmacyBySuperAdminSchema),
  async (req, res) => {
    const updated = await superAdminService.updatePharmacy(
      req.superAdmin!.superAdminId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);

superAdminRouter.patch(
  '/pharmacies/:id/subscription',
  validateBody(updateSubscriptionSchema),
  async (req, res) => {
    const updated = await superAdminService.updateSubscription(
      req.superAdmin!.superAdminId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);

superAdminRouter.patch(
  '/pharmacies/:id/owners/:userId',
  validateBody(updateOwnerUserSchema),
  async (req, res) => {
    const updated = await superAdminService.updateOwnerUser(
      req.superAdmin!.superAdminId,
      String(req.params.id),
      String(req.params.userId),
      req.body,
    );
    res.json(updated);
  },
);

superAdminRouter.get('/audit-logs', async (req, res) => {
  const pharmacyId =
    typeof req.query.pharmacyId === 'string' ? req.query.pharmacyId : undefined;
  const pagination = parsePaginationQuery(req.query) ?? { page: 1, pageSize: 15 };
  const result = await superAdminService.listAuditLogsPaginated(
    { pharmacyId },
    pagination,
  );
  res.json(result);
});
