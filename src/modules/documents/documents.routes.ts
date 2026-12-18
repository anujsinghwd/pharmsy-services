import { Router } from 'express';
import { DocumentCategory, UserRole } from '@prisma/client';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { createDocumentSchema, updateDocumentSchema } from './documents.schema.js';
import {
  documentsService,
  type DocumentExpiryStatus,
} from './documents.service.js';

export const documentsRouter = Router();

documentsRouter.use(authenticate);

const VALID_EXPIRY_STATUSES = new Set<DocumentExpiryStatus>([
  'EXPIRED',
  'EXPIRING_SOON',
  'VALID',
  'NO_EXPIRY',
]);

documentsRouter.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const rawCat = typeof req.query.category === 'string' ? req.query.category : undefined;
  const category =
    rawCat && Object.values(DocumentCategory).includes(rawCat as DocumentCategory)
      ? (rawCat as DocumentCategory)
      : undefined;
  const rawStatus =
    typeof req.query.expiryStatus === 'string' ? req.query.expiryStatus : undefined;
  const expiryStatus =
    rawStatus && VALID_EXPIRY_STATUSES.has(rawStatus as DocumentExpiryStatus)
      ? (rawStatus as DocumentExpiryStatus)
      : undefined;

  const pagination = parsePaginationQuery(req.query);
  const result = await documentsService.listDocuments(
    req.user!.pharmacyId,
    { q, category, expiryStatus },
    pagination,
  );
  res.json(result);
});

documentsRouter.get('/alerts', async (req, res) => {
  const alerts = await documentsService.getExpiryAlerts(req.user!.pharmacyId);
  res.json(alerts);
});

documentsRouter.get('/:id', async (req, res) => {
  const doc = await documentsService.getById(
    req.user!.pharmacyId,
    String(req.params.id),
  );
  res.json(doc);
});

documentsRouter.post(
  '/',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST, UserRole.STOCK_MANAGER),
  validateBody(createDocumentSchema),
  async (req, res) => {
    const created = await documentsService.uploadDocument(
      req.user!.pharmacyId,
      req.user!.userId,
      req.body,
    );
    res.status(201).json(created);
  },
);

documentsRouter.patch(
  '/:id',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST, UserRole.STOCK_MANAGER),
  validateBody(updateDocumentSchema),
  async (req, res) => {
    const updated = await documentsService.updateDocument(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
      req.body,
    );
    res.json(updated);
  },
);

documentsRouter.delete(
  '/:id',
  requireRoles(UserRole.OWNER, UserRole.PHARMACIST),
  async (req, res) => {
    const result = await documentsService.deleteDocument(
      req.user!.pharmacyId,
      req.user!.userId,
      String(req.params.id),
    );
    res.json(result);
  },
);
