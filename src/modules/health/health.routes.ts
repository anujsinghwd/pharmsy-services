import { Router, type Request, type Response } from 'express';
import { healthService } from './health.service.js';

export const healthRouter = Router();

export async function sendHealthStatus(_req: Request, res: Response): Promise<void> {
  const result = await healthService.check();
  res.status(result.healthy ? 200 : 503).json({
    service: 'MedDesk Pharmacy API',
    status: result.status,
    database: result.database,
    timestamp: result.timestamp,
  });
}

healthRouter.get('/', sendHealthStatus);
