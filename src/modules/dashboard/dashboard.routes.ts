import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { dashboardService } from './dashboard.service.js';

export const dashboardRouter = Router();
dashboardRouter.use(authenticate);

dashboardRouter.get('/', async (req, res) => {
  const summary = await dashboardService.getSummary(req.user!.pharmacyId);
  res.json(summary);
});
