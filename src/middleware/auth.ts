import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { UserRole } from '@prisma/client';
import { env } from '../config/env.js';
import { authRepository } from '../modules/auth/auth.repository.js';

export interface AuthUser {
  userId: string;
  pharmacyId: string;
  role: UserRole;
  fullName: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication token is required' });
    return;
  }

  const token = authHeader.slice(7);
  let payload: AuthUser;
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as AuthUser;
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token' });
    return;
  }

  // Re-verify account & tenant active status & latest role from DB so deactivated accounts/tenants are blocked immediately
  const activeUser = await authRepository.findUserAuthState(payload.userId);
  if (!activeUser || !activeUser.isActive || !activeUser.pharmacy.isActive) {
    res.status(401).json({ error: 'Account or pharmacy tenant is inactive or no longer exists' });
    return;
  }

  req.user = {
    userId: activeUser.id,
    pharmacyId: activeUser.pharmacyId,
    role: activeUser.role,
    fullName: activeUser.fullName,
  };
  next();
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthenticated' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Forbidden: requires one of [${allowedRoles.join(', ')}]`,
      });
      return;
    }
    next();
  };
}
