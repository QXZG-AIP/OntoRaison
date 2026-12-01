import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { AuthUser } from '../../db.js';

const DEFAULT_SESSION_EXPIRY_MS = 1000 * 60 * 15;
const DEFAULT_REFRESH_EXPIRY_MS = 1000 * 60 * 60 * 24 * 7;

export type TokenPair = {
  token: string;
  refreshToken: string;
  user: AuthUser;
};

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function parseMsExpression(raw: string | undefined, fallbackMs: number): number {
  if (!raw?.trim()) {
    return fallbackMs;
  }

  const value = raw.trim();
  if (/^[\d\s*]+$/.test(value) && value.includes('*')) {
    const parts = value.split('*').map((part) => Number(part.trim()));
    if (parts.length > 0 && parts.every((n) => Number.isFinite(n) && n > 0)) {
      return parts.reduce((acc, n) => acc * n, 1);
    }
  }

  // Parenthesized LibreChat form: "(1000 * 60 * 60 * 24) * 7"
  const stripped = value.replace(/[()]/g, ' ');
  if (/^[\d\s*]+$/.test(stripped) && stripped.includes('*')) {
    const parts = stripped.split('*').map((part) => Number(part.trim()));
    if (parts.length > 0 && parts.every((n) => Number.isFinite(n) && n > 0)) {
      return parts.reduce((acc, n) => acc * n, 1);
    }
  }

  const asNumber = Number(value);
  if (Number.isFinite(asNumber) && asNumber > 0) {
    return asNumber;
  }

  return fallbackMs;
}

export function readAccessExpirySeconds(): number {
  return Math.max(1, Math.floor(parseMsExpression(process.env.SESSION_EXPIRY, DEFAULT_SESSION_EXPIRY_MS) / 1000));
}

export function readRefreshExpiryMs(): number {
  return Math.max(
    1000,
    parseMsExpression(process.env.REFRESH_TOKEN_EXPIRY, DEFAULT_REFRESH_EXPIRY_MS),
  );
}

export function requireJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new Error('JWT_SECRET is not configured.');
  }
  return secret;
}

export function requireRefreshSecret(): string {
  const secret = process.env.JWT_REFRESH_SECRET?.trim();
  if (!secret) {
    throw new Error('JWT_REFRESH_SECRET is not configured.');
  }
  return secret;
}

export function toPublicUser(user: {
  id: string;
  email?: string;
  username?: string;
  role: string;
}): AuthUser {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    role: user.role,
  };
}

export function issueAccessToken(user: {
  id: string;
  email?: string;
  username?: string;
  provider?: string;
}): string {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      provider: user.provider ?? 'local',
      email: user.email,
    },
    requireJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: readAccessExpirySeconds(),
    },
  );
}

export function assertAdmin(role: string): void {
  const adminRole = process.env.ADMIN_ROLE?.trim() || 'ADMIN';
  if (role !== adminRole) {
    const error = new Error('Admin access required.') as Error & { code: string; status: number };
    error.code = 'FORBIDDEN';
    error.status = 403;
    throw error;
  }
}
