import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { UserRole } from '@prisma/client';
import { env } from '../config/env.js';
import {
  computeSubscriptionState,
  type ComputedSubscriptionState,
} from '../lib/subscription.js';
import { authRepository } from '../modules/auth/auth.repository.js';
import type { AccountType } from '../modules/auth/auth.service.js';

export interface AuthUser {
  userId: string;
  pharmacyId: string;
  role: UserRole;
  fullName: string;
  subscription: ComputedSubscriptionState;
}

export interface AuthSuperAdmin {
  superAdminId: string;
  username: string;
  fullName: string;
  role: 'SUPER_ADMIN';
}

export interface SessionActor {
  accountType: AccountType;
  actorId: string;
}

interface RawJwtPayload {
  accountType?: AccountType;
  userId: string;
  pharmacyId?: string;
  role: string;
  fullName: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      superAdmin?: AuthSuperAdmin;
      sessionActor?: SessionActor;
    }
  }
}

function extractVerifiedPayload(req: Request, res: Response): RawJwtPayload | null {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication token is required' });
    return null;
  }

  const token = authHeader.slice(7);
  try {
    return jwt.verify(token, env.JWT_SECRET) as RawJwtPayload;
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token' });
    return null;
  }
}

/**
 * Allows either an active Pharmacy User (even with an expired subscription,
 * so /auth/me can report subscription details cleanly) or an active Super Admin.
 */
export async function authenticateSession(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const payload = extractVerifiedPayload(req, res);
  if (!payload) return;

  const accountType: AccountType =
    payload.accountType === 'SUPER_ADMIN' || payload.role === 'SUPER_ADMIN'
      ? 'SUPER_ADMIN'
      : 'PHARMACY_USER';

  if (accountType === 'SUPER_ADMIN') {
    const admin = await authRepository.findSuperAdminById(payload.userId);
    if (!admin || !admin.isActive) {
      res.status(401).json({ error: 'Super admin account is inactive or no longer exists' });
      return;
    }
    req.superAdmin = {
      superAdminId: admin.id,
      username: admin.username,
      fullName: admin.fullName,
      role: 'SUPER_ADMIN',
    };
    req.sessionActor = { accountType: 'SUPER_ADMIN', actorId: admin.id };
    next();
    return;
  }

  const activeUser = await authRepository.findUserAuthState(payload.userId);
  if (!activeUser || !activeUser.isActive || !activeUser.pharmacy.isActive) {
    res.status(401).json({ error: 'Account or pharmacy tenant is inactive or no longer exists' });
    return;
  }

  const subscription = computeSubscriptionState(activeUser.pharmacy);
  req.user = {
    userId: activeUser.id,
    pharmacyId: activeUser.pharmacyId,
    role: activeUser.role,
    fullName: activeUser.fullName,
    subscription,
  };
  req.sessionActor = { accountType: 'PHARMACY_USER', actorId: activeUser.id };
  next();
}

/**
 * Enforces an active Pharmacy User belonging to an active Pharmacy tenant
 * with a non-expired, non-suspended subscription.
 */
export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const payload = extractVerifiedPayload(req, res);
  if (!payload) return;

  if (payload.accountType === 'SUPER_ADMIN' || payload.role === 'SUPER_ADMIN') {
    res.status(403).json({
      error: 'Pharmacy tenant account is required for this endpoint',
    });
    return;
  }

  const activeUser = await authRepository.findUserAuthState(payload.userId);
  if (!activeUser || !activeUser.isActive || !activeUser.pharmacy.isActive) {
    res.status(401).json({ error: 'Account or pharmacy tenant is inactive or no longer exists' });
    return;
  }

  const subscription = computeSubscriptionState(activeUser.pharmacy);
  if (subscription.isExpired) {
    res.status(403).json({
      error:
        subscription.message ??
        'Pharmacy subscription has expired. Please renew to continue.',
      code: 'SUBSCRIPTION_EXPIRED',
      subscription,
    });
    return;
  }

  req.user = {
    userId: activeUser.id,
    pharmacyId: activeUser.pharmacyId,
    role: activeUser.role,
    fullName: activeUser.fullName,
    subscription,
  };
  req.sessionActor = { accountType: 'PHARMACY_USER', actorId: activeUser.id };
  next();
}

export async function authenticateSuperAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const payload = extractVerifiedPayload(req, res);
  if (!payload) return;

  if (payload.accountType !== 'SUPER_ADMIN' && payload.role !== 'SUPER_ADMIN') {
    res.status(403).json({ error: 'Forbidden: Super Admin access required' });
    return;
  }

  const admin = await authRepository.findSuperAdminById(payload.userId);
  if (!admin || !admin.isActive) {
    res.status(401).json({ error: 'Super admin account is inactive or no longer exists' });
    return;
  }

  req.superAdmin = {
    superAdminId: admin.id,
    username: admin.username,
    fullName: admin.fullName,
    role: 'SUPER_ADMIN',
  };
  req.sessionActor = { accountType: 'SUPER_ADMIN', actorId: admin.id };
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
