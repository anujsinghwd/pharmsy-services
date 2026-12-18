import { Router } from 'express';
import { healthService } from './health.service.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const result = await healthService.check();
  res.status(result.healthy ? 200 : 503).json({
    status: result.status,
    database: result.database,
    timestamp: result.timestamp,
  });
});
