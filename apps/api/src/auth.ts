import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { findUserById, type AuthUser } from './db.js';

export type AuthedRequest = Request & { user?: AuthUser };

type JwtPayload = {
  id?: string;
  email?: string;
  username?: string;
};

/** Open-source default: no user system. Set AUTH_MODE=jwt for private deployments. */
export function isAuthDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = (env.AUTH_MODE || 'none').trim().toLowerCase();
  return mode === 'none' || mode === 'off' || mode === 'disabled';
}

function passthrough(_req: Request, _res: Response, next: NextFunction): void {
  next();
}

function readBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice('Bearer '.length).trim();
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

export function requireJwtAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (isAuthDisabled()) {
    next();
    return;
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    res.status(500).json({ code: 'NOT_CONFIGURED', message: 'JWT_SECRET is not configured.' });
    return;
  }

  const token = readBearer(req);
  if (!token) {
    res.status(401).json({ code: 'UNAUTHORIZED', message: 'Missing Bearer token.' });
    return;
  }

  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, secret, { algorithms: ['HS256'] }) as JwtPayload;
  } catch {
    res.status(401).json({ code: 'UNAUTHORIZED', message: 'Invalid or expired token.' });
    return;
  }

  const userId = typeof payload.id === 'string' ? payload.id : '';
  if (!userId) {
    res.status(401).json({ code: 'UNAUTHORIZED', message: 'Token missing user id.' });
    return;
  }

  void findUserById(userId)
    .then((user) => {
      if (!user) {
        res.status(401).json({ code: 'UNAUTHORIZED', message: 'User not found.' });
        return;
      }
      req.user = user;
      next();
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Auth lookup failed.';
      res.status(500).json({ code: 'AUTH_ERROR', message });
    });
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (isAuthDisabled()) {
    next();
    return;
  }

  const adminRole = process.env.ADMIN_ROLE?.trim() || 'ADMIN';
  if (req.user?.role !== adminRole) {
    res.status(403).json({ code: 'FORBIDDEN', message: 'Admin access required.' });
    return;
  }
  next();
}

/** No-op helper for routes that only apply JWT when auth is enabled. */
export const maybeRequireJwtAuth = isAuthDisabled() ? passthrough : requireJwtAuth;
