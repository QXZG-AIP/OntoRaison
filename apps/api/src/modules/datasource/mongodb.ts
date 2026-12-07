import { MongoClient } from 'mongodb';
import type { Db, MongoClientOptions } from 'mongodb';
import { redactSecrets } from './crypto.js';
import type { DbObjectName } from './dialects.js';
import {
  DatasourceError,
  type DecryptedConnectionConfig,
  type TestConnectionResult,
} from './types.js';

export type MongoConnection = {
  uri: string;
  database: string;
  options: MongoClientOptions;
};

function parseTls(value: string | null): boolean | undefined {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}

function withTimeouts(timeoutMs: number, extra: MongoClientOptions): MongoClientOptions {
  return {
    serverSelectionTimeoutMS: timeoutMs,
    connectTimeoutMS: timeoutMs,
    socketTimeoutMS: timeoutMs,
    ...extra,
  };
}

export function resolveMongoConnection(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
): MongoConnection {
  const rawUri = cfg.uri?.trim();
  if (rawUri) {
    let url: URL;
    try {
      url = new URL(rawUri);
    } catch {
      throw new DatasourceError('Invalid MongoDB URI.', 400, 'INVALID_INPUT');
    }
    if (url.protocol !== 'mongodb:' && url.protocol !== 'mongodb+srv:') {
      throw new DatasourceError(
        'MongoDB URI must start with mongodb:// or mongodb+srv://.',
        400,
        'INVALID_INPUT',
      );
    }

    let database: string;
    try {
      database = decodeURIComponent(url.pathname.replace(/^\//, ''));
    } catch {
      throw new DatasourceError('Invalid MongoDB URI database.', 400, 'INVALID_INPUT');
    }
    if (!database) {
      throw new DatasourceError('MongoDB URI must include a database.', 400, 'INVALID_INPUT');
    }

    const authSource = url.searchParams.get('authSource') ?? cfg.authSource;
    const replicaSet = url.searchParams.get('replicaSet') ?? cfg.replicaSet;
    const tls = parseTls(url.searchParams.get('tls')) ?? cfg.tls;
    const auth =
      url.username === '' && cfg.username && cfg.password
        ? { username: cfg.username, password: cfg.password }
        : undefined;

    return {
      uri: rawUri,
      database,
      options: withTimeouts(timeoutMs, {
        ...(authSource ? { authSource } : {}),
        ...(replicaSet ? { replicaSet } : {}),
        ...(tls === undefined ? {} : { tls }),
        ...(auth ? { auth } : {}),
      }),
    };
  }

  if (!cfg.host?.trim()) {
    throw new DatasourceError('Host is required.', 400, 'INVALID_INPUT');
  }
  if (!cfg.dbname?.trim()) {
    throw new DatasourceError('Database name is required.', 400, 'INVALID_INPUT');
  }

  const database = cfg.dbname.trim();
  const port = Number.isFinite(cfg.port) && cfg.port > 0 ? cfg.port : 27017;
  const credentials =
    cfg.username && cfg.password
      ? `${encodeURIComponent(cfg.username)}:${encodeURIComponent(cfg.password)}@`
      : '';
  return {
    uri: `mongodb://${credentials}${cfg.host.trim()}:${port}/${encodeURIComponent(database)}`,
    database,
    options: withTimeouts(timeoutMs, {
      ...(cfg.authSource ? { authSource: cfg.authSource } : {}),
      ...(cfg.replicaSet ? { replicaSet: cfg.replicaSet } : {}),
      ...(cfg.tls === undefined ? {} : { tls: cfg.tls }),
    }),
  };
}

async function withMongo<T>(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
  run: (db: Db, connection: MongoConnection) => Promise<T>,
): Promise<T> {
  const connection = resolveMongoConnection(cfg, timeoutMs);
  const client = new MongoClient(connection.uri, connection.options);
  try {
    await client.connect();
    return await run(client.db(connection.database), connection);
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function mongoTest(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
): Promise<TestConnectionResult> {
  const started = Date.now();
  try {
    await withMongo(cfg, timeoutMs, (db) => db.command({ ping: 1 }));
    return { ok: true, message: 'Connection successful.', latencyMs: Date.now() - started };
  } catch (error) {
    const message =
      error instanceof Error ? redactSecrets(error.message) : 'Connection test failed.';
    return { ok: false, message };
  }
}

export async function mongoListObjects(
  cfg: DecryptedConnectionConfig,
  kind: 'collection' | 'view',
  opts: { timeoutMs?: number } = {},
): Promise<DbObjectName[]> {
  const timeoutMs = opts.timeoutMs ?? 5000;
  return withMongo(cfg, timeoutMs, async (db, connection) => {
    const infos = await db.listCollections({}, { nameOnly: false }).toArray();
    return infos
      .filter((info) => info.type === kind)
      .map((info) => ({ namespace: connection.database, name: info.name }));
  });
}
