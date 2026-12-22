import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { csrfProtection, getAllowedOrigins } from './middleware/csrf.js';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRouter, sendHealthStatus } from './modules/health/health.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { pharmacyRouter } from './modules/pharmacy/pharmacy.routes.js';
import { medicinesRouter } from './modules/medicines/medicines.routes.js';
import { suppliersRouter } from './modules/parties/suppliers.routes.js';
import { customersRouter } from './modules/parties/customers.routes.js';
import { inventoryRouter } from './modules/inventory/inventory.routes.js';
import { purchasesRouter } from './modules/purchases/purchases.routes.js';
import { salesRouter } from './modules/sales/sales.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import { cashRouter } from './modules/cash/cash.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { integrationsRouter } from './modules/integrations/integrations.routes.js';
import { documentsRouter } from './modules/documents/documents.routes.js';
import { superAdminRouter } from './modules/super-admin/superAdmin.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  const allowedOrigins = getAllowedOrigins();
  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
    }),
  );
  // Allow larger base64 payloads only for multi-bill purchase invoice scanning
  const scanJsonParser = express.json({ limit: '30mb' });
  app.use('/api/purchases/scan', scanJsonParser);
  app.use('/purchases/scan', scanJsonParser);
  app.use(express.json({ limit: '8mb' }));
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  app.use(csrfProtection);

  app.get('/', sendHealthStatus);
  app.get('/api', sendHealthStatus);

  const apiRouter = express.Router();
  apiRouter.use('/health', healthRouter);
  apiRouter.use('/auth', authRouter);
  apiRouter.use('/pharmacy', pharmacyRouter);
  apiRouter.use('/medicines', medicinesRouter);
  apiRouter.use('/suppliers', suppliersRouter);
  apiRouter.use('/customers', customersRouter);
  apiRouter.use('/inventory', inventoryRouter);
  apiRouter.use('/purchases', purchasesRouter);
  apiRouter.use('/sales', salesRouter);
  apiRouter.use('/payments', paymentsRouter);
  apiRouter.use('/cash', cashRouter);
  apiRouter.use('/dashboard', dashboardRouter);
  apiRouter.use('/reports', reportsRouter);
  apiRouter.use('/audit', auditRouter);
  apiRouter.use('/integrations', integrationsRouter);
  apiRouter.use('/documents', documentsRouter);
  apiRouter.use('/super-admin', superAdminRouter);

  // Support both /api/* (proxy/path style) and /* (dedicated API subdomain without /api suffix)
  app.use('/api', apiRouter);
  app.use('/', apiRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  app.use(errorHandler);
  return app;
}
