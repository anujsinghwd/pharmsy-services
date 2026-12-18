import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { changePasswordSchema, loginSchema } from './auth.schema.js';
import { authService } from './auth.service.js';

export const authRouter = Router();

authRouter.get('/status', async (_req, res) => {
  const status = await authService.getStatus();
  res.json(status);
});

authRouter.post('/login', validateBody(loginSchema), async (req, res) => {
  const result = await authService.login(req.body);
  res.json(result);
});

authRouter.get('/me', authenticate, async (req, res) => {
  const profile = await authService.getMe(req.user!.userId);
  res.json(profile);
});

authRouter.post('/refresh', authenticate, async (req, res) => {
  const refreshed = await authService.refreshToken(req.user!.userId);
  res.json(refreshed);
});

authRouter.post(
  '/change-password',
  authenticate,
  validateBody(changePasswordSchema),
  async (req, res) => {
    const result = await authService.changePassword(req.user!.userId, req.body);
    res.json(result);
  },
);

authRouter.post('/logout', authenticate, (_req, res) => {
  res.json({ message: 'Logged out' });
});
