import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';
import jwt from 'jsonwebtoken';
import type { AuthUser } from '../../db.js';
import {
  hashToken,
  issueAccessToken,
  readRefreshExpiryMs,
  requireRefreshSecret,
  toPublicUser,
  type TokenPair,
} from './tokens.js';

const ontologySessionSchema = new Schema(
  {
    refreshTokenHash: { type: String, required: true, index: true },
    expiration: { type: Date, required: true, expires: 0 },
    user: { type: Schema.Types.ObjectId, required: true, index: true },
  },
  { collection: 'ontology_sessions' },
);

type OntologySessionDoc = InferSchemaType<typeof ontologySessionSchema> & {
  _id: mongoose.Types.ObjectId;
};

type OntologySessionModel = Model<OntologySessionDoc>;

function getSessionModel(): OntologySessionModel {
  return (
    (mongoose.models.OntologySession as OntologySessionModel | undefined) ??
    mongoose.model<OntologySessionDoc>('OntologySession', ontologySessionSchema)
  );
}

type RefreshPayload = {
  id?: string;
  sessionId?: string;
};

export async function createTokenPair(user: {
  id: string;
  email?: string;
  username?: string;
  role: string;
  provider?: string;
}): Promise<TokenPair> {
  if (!mongoose.Types.ObjectId.isValid(user.id)) {
    throw new Error('Invalid user id for session.');
  }

  const Session = getSessionModel();
  const expiresInMs = readRefreshExpiryMs();
  const expiration = new Date(Date.now() + expiresInMs);
  const session = new Session({
    user: new mongoose.Types.ObjectId(user.id),
    expiration,
    refreshTokenHash: 'pending',
  });

  const refreshToken = jwt.sign(
    {
      id: user.id,
      sessionId: String(session._id),
    },
    requireRefreshSecret(),
    {
      algorithm: 'HS256',
      expiresIn: Math.max(1, Math.floor((expiration.getTime() - Date.now()) / 1000)),
    },
  );

  session.refreshTokenHash = hashToken(refreshToken);
  await session.save();

  return {
    token: issueAccessToken(user),
    refreshToken,
    user: toPublicUser(user),
  };
}

export async function rotateTokenPair(
  refreshToken: string,
  loadUser: (userId: string) => Promise<AuthUser | null>,
): Promise<TokenPair> {
  let payload: RefreshPayload;
  try {
    payload = jwt.verify(refreshToken, requireRefreshSecret(), {
      algorithms: ['HS256'],
    }) as RefreshPayload;
  } catch {
    const error = new Error('Invalid or expired refresh token.') as Error & {
      code: string;
      status: number;
    };
    error.code = 'UNAUTHORIZED';
    error.status = 401;
    throw error;
  }

  const userId = typeof payload.id === 'string' ? payload.id : '';
  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
  if (!userId || !sessionId || !mongoose.Types.ObjectId.isValid(sessionId)) {
    const error = new Error('Invalid refresh token payload.') as Error & {
      code: string;
      status: number;
    };
    error.code = 'UNAUTHORIZED';
    error.status = 401;
    throw error;
  }

  const Session = getSessionModel();
  const session = await Session.findOne({
    _id: sessionId,
    user: userId,
    refreshTokenHash: hashToken(refreshToken),
    expiration: { $gt: new Date() },
  });

  if (!session) {
    const error = new Error('Refresh session not found or expired.') as Error & {
      code: string;
      status: number;
    };
    error.code = 'UNAUTHORIZED';
    error.status = 401;
    throw error;
  }

  const user = await loadUser(userId);
  if (!user) {
    await Session.deleteOne({ _id: session._id });
    const error = new Error('User not found.') as Error & { code: string; status: number };
    error.code = 'UNAUTHORIZED';
    error.status = 401;
    throw error;
  }

  const expiresInMs = readRefreshExpiryMs();
  session.expiration = new Date(Date.now() + expiresInMs);

  const nextRefreshToken = jwt.sign(
    {
      id: user.id,
      sessionId: String(session._id),
    },
    requireRefreshSecret(),
    {
      algorithm: 'HS256',
      expiresIn: Math.max(1, Math.floor((session.expiration.getTime() - Date.now()) / 1000)),
    },
  );

  session.refreshTokenHash = hashToken(nextRefreshToken);
  await session.save();

  return {
    token: issueAccessToken(user),
    refreshToken: nextRefreshToken,
    user: toPublicUser(user),
  };
}

export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  if (!refreshToken.trim()) {
    return;
  }

  try {
    const payload = jwt.verify(refreshToken, requireRefreshSecret(), {
      algorithms: ['HS256'],
    }) as RefreshPayload;
    const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
    if (sessionId && mongoose.Types.ObjectId.isValid(sessionId)) {
      await getSessionModel().deleteOne({
        _id: sessionId,
        refreshTokenHash: hashToken(refreshToken),
      });
      return;
    }
  } catch {
    // Fall through to hash-only delete for already-expired tokens.
  }

  await getSessionModel().deleteOne({ refreshTokenHash: hashToken(refreshToken) });
}
