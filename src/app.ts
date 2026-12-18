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

  const allowedOrigins = getAllowedOrigins();
  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
    }),
  );
  app.use(express.json({ limit: '8mb' }));
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  app.use('/api', csrfProtection);

  app.get('/', sendHealthStatus);
  app.get('/api', sendHealthStatus);
  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/pharmacy', pharmacyRouter);
  app.use('/api/medicines', medicinesRouter);
  app.use('/api/suppliers', suppliersRouter);
  app.use('/api/customers', customersRouter);
  app.use('/api/inventory', inventoryRouter);
  app.use('/api/purchases', purchasesRouter);
  app.use('/api/sales', salesRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/cash', cashRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/audit', auditRouter);
  app.use('/api/integrations', integrationsRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/super-admin', superAdminRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  app.use(errorHandler);
  return app;
}
