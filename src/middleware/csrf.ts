import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

export const CSRF_COOKIE_NAME = 'meddesk_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function getSigningKey(): Buffer {
  const secret =
    env.CSRF_SECRET ??
    crypto.createHmac('sha256', env.JWT_SECRET).update('meddesk-csrf-key').digest('hex');
  return crypto.createHash('sha256').update(secret).digest();
}

function signNonce(nonce: string): string {
  return crypto.createHmac('sha256', getSigningKey()).update(nonce).digest('hex');
}

export function generateCsrfToken(): string {
  const nonce = crypto.randomBytes(24).toString('hex');
  const sig = signNonce(nonce);
  return `${nonce}.${sig}`;
}

export function verifyCsrfTokenFormat(token: string | undefined): token is string {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [nonce, sig] = parts;
  if (!nonce || !sig || !/^[a-f0-9]{48}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(sig)) {
    return false;
  }
  const expectedSig = signNonce(nonce);
  const sigBuf = Buffer.from(sig, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (sigBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expectedBuf);
}

export function tokensMatchConstantTime(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function getAllowedOrigins(): string[] {
  return env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export function issueCsrfTokenCookie(req: Request, res: Response): string {
  const cookies = parseCookies(req.headers.cookie);
  const existing = cookies[CSRF_COOKIE_NAME];
  const token = verifyCsrfTokenFormat(existing) ? existing : generateCsrfToken();

  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: 24 * 60 * 60 * 1000, // 24h
  });

  return token;
}

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  // Optional Origin defense-in-depth when browser sends Origin header
  const originHeader = req.headers.origin;
  if (originHeader) {
    const allowed = getAllowedOrigins();
    const requestHost = req.get('host');
    let sameHost = false;
    try {
      sameHost = Boolean(requestHost && new URL(originHeader).host === requestHost);
    } catch {
      sameHost = false;
    }
    if (
      !sameHost &&
      allowed.length > 0 &&
      !allowed.includes('*') &&
      !allowed.includes(originHeader)
    ) {
      res.status(403).json({
        error: 'Origin not allowed by CSRF policy',
        code: 'CSRF_ORIGIN_MISMATCH',
      });
      return;
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[CSRF_COOKIE_NAME];
  const headerTokenRaw = req.headers[CSRF_HEADER_NAME];
  const headerToken = Array.isArray(headerTokenRaw) ? headerTokenRaw[0] : headerTokenRaw;

  if (
    !verifyCsrfTokenFormat(cookieToken) ||
    !verifyCsrfTokenFormat(headerToken) ||
    !tokensMatchConstantTime(cookieToken, headerToken)
  ) {
    res.status(403).json({
      error: 'Invalid or missing CSRF token',
      code: 'CSRF_TOKEN_INVALID',
    });
    return;
  }

  next();
}
