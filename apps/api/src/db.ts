import mongoose from 'mongoose';

export type AuthUser = {
  id: string;
  email?: string;
  username?: string;
  role: string;
};

export type AuthUserWithPassword = AuthUser & {
  password: string;
  provider?: string;
  emailVerified?: boolean;
};

/**
 * LibreChat users collection — same Mongo DB. Only reachable in `AUTH_MODE=jwt`,
 * which `resolveStorageConfig` allows on the mongo driver alone; the ontology
 * collections themselves go through `storage/`.
 */
export async function findUserByEmailForLogin(
  email: string,
): Promise<AuthUserWithPassword | null> {
  const db = mongoose.connection.db;
  if (!db) {
    return null;
  }

  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  const doc = (await db.collection('users').findOne(
    { email: normalized },
    {
      projection: {
        email: 1,
        username: 1,
        role: 1,
        password: 1,
        provider: 1,
        emailVerified: 1,
      },
    },
  )) as Record<string, unknown> | null;

  if (!doc) {
    return null;
  }

  const id =
    doc._id != null
      ? String(doc._id)
      : typeof doc.id === 'string'
        ? doc.id
        : '';
  if (!id || typeof doc.password !== 'string' || !doc.password) {
    return null;
  }

  return {
    id,
    email: typeof doc.email === 'string' ? doc.email : undefined,
    username: typeof doc.username === 'string' ? doc.username : undefined,
    role: typeof doc.role === 'string' ? doc.role : 'USER',
    password: doc.password,
    provider: typeof doc.provider === 'string' ? doc.provider : undefined,
    emailVerified: doc.emailVerified === true,
  };
}

/** LibreChat users collection — same Mongo DB. */
export async function findUserById(userId: string): Promise<AuthUser | null> {
  const db = mongoose.connection.db;
  if (!db) {
    return null;
  }

  const users = db.collection('users');
  let doc: Record<string, unknown> | null = null;

  if (mongoose.Types.ObjectId.isValid(userId)) {
    doc = (await users.findOne(
      { _id: new mongoose.Types.ObjectId(userId) },
      { projection: { email: 1, username: 1, role: 1 } },
    )) as Record<string, unknown> | null;
  }

  if (!doc) {
    doc = (await users.findOne(
      { id: userId },
      { projection: { email: 1, username: 1, role: 1 } },
    )) as Record<string, unknown> | null;
  }

  if (!doc) {
    return null;
  }

  return {
    id: userId,
    email: typeof doc.email === 'string' ? doc.email : undefined,
    username: typeof doc.username === 'string' ? doc.username : undefined,
    role: typeof doc.role === 'string' ? doc.role : 'USER',
  };
}
