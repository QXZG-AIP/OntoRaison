import type { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { findUserByEmailForLogin, findUserById } from '../../db.js';
import { requireJwtAuth, type AuthedRequest } from '../../auth.js';
import { createTokenPair, revokeRefreshToken, rotateTokenPair } from './session.js';
import { assertAdmin, requireJwtSecret, toPublicUser } from './tokens.js';

type LoginBody = {
  email?: unknown;
  password?: unknown;
};

type RefreshBody = {
  refreshToken?: unknown;
};

function allowUnverifiedEmailLogin(): boolean {
  const raw = process.env.ALLOW_UNVERIFIED_EMAIL_LOGIN?.trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

function sendAuthError(res: Response, error: unknown): void {
  if (error && typeof error === 'object' && 'status' in error && 'code' in error) {
    const status = Number((error as { status: number }).status);
    const code = String((error as { code: string }).code);
    const message =
      error instanceof Error ? error.message : 'Authentication request failed.';
    res.status(Number.isFinite(status) ? status : 500).json({ code, message });
    return;
  }

  const message = error instanceof Error ? error.message : 'Authentication request failed.';
  if (message.includes('JWT_REFRESH_SECRET') || message.includes('JWT_SECRET')) {
    res.status(500).json({ code: 'NOT_CONFIGURED', message });
    return;
  }
  res.status(500).json({ code: 'AUTH_ERROR', message });
}

/** Shared-user login; issues access + ontology refresh pair. */
export async function loginHandler(req: Request, res: Response): Promise<void> {
  try {
    requireJwtSecret();

    const body = (req.body ?? {}) as LoginBody;
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        message: 'Email and password are required.',
      });
      return;
    }

    const user = await findUserByEmailForLogin(email);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'Invalid email or password.' });
      return;
    }

    const matched = await bcrypt.compare(password, user.password);
    if (!matched) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'Invalid email or password.' });
      return;
    }

    if (!user.emailVerified && !allowUnverifiedEmailLogin()) {
      res.status(403).json({ code: 'EMAIL_NOT_VERIFIED', message: 'Email is not verified.' });
      return;
    }

    assertAdmin(user.role);
    const pair = await createTokenPair(user);
    res.status(200).json(pair);
  } catch (error: unknown) {
    sendAuthError(res, error);
  }
}

/** Rotate ontology refresh token → new access + refresh. */
export async function refreshHandler(req: Request, res: Response): Promise<void> {
  try {
    const body = (req.body ?? {}) as RefreshBody;
    const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken.trim() : '';
    if (!refreshToken) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        message: 'refreshToken is required.',
      });
      return;
    }

    const pair = await rotateTokenPair(refreshToken, findUserById);
    assertAdmin(pair.user.role);
    res.status(200).json(pair);
  } catch (error: unknown) {
    sendAuthError(res, error);
  }
}

/**
 * Exchange a valid host-app (or ontology) access JWT for a fresh ontology token pair.
 * Used after host-app redirect `#token=` so the platform owns refresh thereafter.
 */
export async function exchangeHandler(req: Request, res: Response): Promise<void> {
  try {
    const header = req.headers.authorization;
    const bearer =
      typeof header === 'string' && header.startsWith('Bearer ')
        ? header.slice('Bearer '.length).trim()
        : '';
    if (!bearer) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'Missing Bearer token.' });
      return;
    }

    let payload: { id?: string };
    try {
      payload = jwt.verify(bearer, requireJwtSecret(), { algorithms: ['HS256'] }) as {
        id?: string;
      };
    } catch {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'Invalid or expired token.' });
      return;
    }

    const userId = typeof payload.id === 'string' ? payload.id : '';
    if (!userId) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'Token missing user id.' });
      return;
    }

    const user = await findUserById(userId);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'User not found.' });
      return;
    }

    assertAdmin(user.role);
    const pair = await createTokenPair(user);
    res.status(200).json(pair);
  } catch (error: unknown) {
    sendAuthError(res, error);
  }
}

/** Revoke the current ontology refresh session (best-effort). */
export async function logoutHandler(req: Request, res: Response): Promise<void> {
  try {
    const body = (req.body ?? {}) as RefreshBody;
    const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken.trim() : '';
    if (refreshToken) {
      await revokeRefreshToken(refreshToken);
    }
    res.status(200).json({ ok: true });
  } catch (error: unknown) {
    sendAuthError(res, error);
  }
}

export function meHandler(req: AuthedRequest, res: Response): void {
  res.status(200).json({ user: req.user ? toPublicUser(req.user) : null });
}

export { requireJwtAuth };
