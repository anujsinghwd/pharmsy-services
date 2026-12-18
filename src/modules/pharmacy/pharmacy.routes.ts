import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import {
  createUserSchema,
  loginSchema,
  setupSchema,
  updateProfileSchema,
  updateUserSchema,
} from './pharmacy.schema.js';
import { pharmacyService } from './pharmacy.service.js';

export const pharmacyRouter = Router();

pharmacyRouter.post('/setup', validateBody(setupSchema), async (req, res) => {
  const result = await pharmacyService.setup(req.body);
  res.status(201).json(result);
});

pharmacyRouter.post('/register', validateBody(setupSchema), async (req, res) => {
  const result = await pharmacyService.setup(req.body);
  res.status(201).json(result);
});

pharmacyRouter.post('/login', validateBody(loginSchema), async (req, res) => {
  const result = await pharmacyService.login(req.body);
  res.json(result);
});

pharmacyRouter.get('/profile', authenticate, async (req, res) => {
  const pharmacy = await pharmacyService.getProfile(req.user!.pharmacyId);
  res.json(pharmacy);
});

pharmacyRouter.patch(
  '/profile',
  authenticate,
  requireRoles(UserRole.OWNER),
  validateBody(updateProfileSchema),
  async (req, res) => {
    const updated = await pharmacyService.updateProfile(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.json(updated);
  },
);

pharmacyRouter.get('/users', authenticate, requireRoles(UserRole.OWNER), async (req, res) => {
  const pagination = parsePaginationQuery(req.query);
  if (pagination) {
    const result = await pharmacyService.listUsersPaginated(
      req.user!.pharmacyId,
      pagination,
    );
    res.json(result);
    return;
  }
  const users = await pharmacyService.listUsers(req.user!.pharmacyId);
  res.json(users);
});

pharmacyRouter.get(
  '/users/activity',
  authenticate,
  requireRoles(UserRole.OWNER),
  async (req, res) => {
    const userId = typeof req.query.userId === 'string' ? req.query.userId : undefined;
    const pagination = parsePaginationQuery(req.query);
    if (pagination) {
      const result = await pharmacyService.listUserActivityPaginated(
        req.user!.pharmacyId,
        userId,
        pagination,
      );
      res.json(result);
      return;
    }
    const activity = await pharmacyService.listUserActivity(req.user!.pharmacyId, userId);
    res.json(activity);
  },
);

pharmacyRouter.post(
  '/users',
  authenticate,
  requireRoles(UserRole.OWNER),
  validateBody(createUserSchema),
  async (req, res) => {
    const created = await pharmacyService.createUser(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.status(201).json(created);
  },
);

pharmacyRouter.patch(
  '/users/:id',
  authenticate,
  requireRoles(UserRole.OWNER),
  validateBody(updateUserSchema),
  async (req, res) => {
    const updated = await pharmacyService.updateUser(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);
