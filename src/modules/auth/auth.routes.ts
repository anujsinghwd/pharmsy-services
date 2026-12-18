import { Router } from 'express';
import { authenticateSession } from '../../middleware/auth.js';
import { issueCsrfTokenCookie } from '../../middleware/csrf.js';
import { validateBody } from '../../middleware/validate.js';
import { changePasswordSchema, loginSchema } from './auth.schema.js';
import { authService } from './auth.service.js';

export const authRouter = Router();

authRouter.get('/csrf', (req, res) => {
  const csrfToken = issueCsrfTokenCookie(req, res);
  res.json({ csrfToken });
});

authRouter.get('/status', async (req, res) => {
  const status = await authService.getStatus();
  const csrfToken = issueCsrfTokenCookie(req, res);
  res.json({ ...status, csrfToken });
});

authRouter.post('/login', validateBody(loginSchema), async (req, res) => {
  const result = await authService.login(req.body);
  res.json(result);
});

authRouter.get('/me', authenticateSession, async (req, res) => {
  const session = req.sessionActor!;
  const profile = await authService.getMe(session.actorId, session.accountType);
  res.json(profile);
});

authRouter.post('/refresh', authenticateSession, async (req, res) => {
  const session = req.sessionActor!;
  const refreshed = await authService.refreshToken(session.actorId, session.accountType);
  res.json(refreshed);
});

authRouter.post(
  '/change-password',
  authenticateSession,
  validateBody(changePasswordSchema),
  async (req, res) => {
    const session = req.sessionActor!;
    const result = await authService.changePassword(
      session.actorId,
      session.accountType,
      req.body,
    );
    res.json(result);
  },
);

authRouter.post('/logout', authenticateSession, (_req, res) => {
  res.json({ message: 'Logged out' });
});
