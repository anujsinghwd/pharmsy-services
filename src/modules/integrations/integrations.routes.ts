import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import {
  testCloudinarySchema,
  upsertCloudinarySchema,
} from './integrations.schema.js';
import { integrationsService } from './integrations.service.js';

export const integrationsRouter = Router();

integrationsRouter.use(authenticate);

integrationsRouter.get('/', async (req, res) => {
  const isOwner = req.user!.role === UserRole.OWNER;
  const result = await integrationsService.listIntegrations(
    req.user!.pharmacyId,
    isOwner,
  );
  res.json(result);
});

integrationsRouter.get(
  '/cloudinary',
  requireRoles(UserRole.OWNER),
  async (req, res) => {
    const config = await integrationsService.getCloudinaryConfig(
      req.user!.pharmacyId,
    );
    res.json(config);
  },
);

integrationsRouter.put(
  '/cloudinary',
  requireRoles(UserRole.OWNER),
  validateBody(upsertCloudinarySchema),
  async (req, res) => {
    const saved = await integrationsService.upsertCloudinary(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.json(saved);
  },
);

integrationsRouter.post(
  '/cloudinary/test',
  requireRoles(UserRole.OWNER),
  validateBody(testCloudinarySchema),
  async (req, res) => {
    const result = await integrationsService.testCloudinaryConnection(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.json(result);
  },
);

integrationsRouter.delete(
  '/cloudinary',
  requireRoles(UserRole.OWNER),
  async (req, res) => {
    const result = await integrationsService.disconnectCloudinary(
      req.user!.pharmacyId,
      req.user!.userId,
    );
    res.json(result);
  },
);
