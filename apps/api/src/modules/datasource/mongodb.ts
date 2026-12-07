import { Binary, Decimal128, Long, MongoClient, ObjectId } from 'mongodb';
import type { Db, MongoClientOptions } from 'mongodb';
import { redactSecrets } from './crypto.js';
import type { DbObjectName, DbTableColumn } from './dialects.js';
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

function mongoFieldType(value: unknown): string {
  if (value instanceof ObjectId || value instanceof Binary) return 'string';
  if (value instanceof Decimal128) return 'number';
  if (Long.isLong(value)) return 'integer';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'bigint') return 'integer';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  if (value instanceof Date) return 'datetime';
  if (Array.isArray(value)) return 'array';
  if (value && typeof value === 'object') return 'object';
  return 'string';
}

export async function mongoColumns(
  cfg: DecryptedConnectionConfig,
  collection: string,
  opts: { timeoutMs?: number } = {},
): Promise<DbTableColumn[]> {
  const timeoutMs = opts.timeoutMs ?? 5000;
  try {
    return await withMongo(cfg, timeoutMs, async (db) => {
      const docs = await db
        .collection(collection)
        .aggregate([{ $sample: { size: 100 } }], { maxTimeMS: timeoutMs })
        .toArray();
      const fields = new Map<string, { type: string; seen: number; nulls: number }>();
      for (const doc of docs) {
        for (const [name, value] of Object.entries(doc)) {
          const current = fields.get(name) ?? { type: '', seen: 0, nulls: 0 };
          current.seen += 1;
          if (value === null || value === undefined) {
            current.nulls += 1;
          } else if (!current.type) {
            current.type = mongoFieldType(value);
          }
          fields.set(name, current);
        }
      }
      return [...fields.entries()].map(([name, field]) => ({
        name,
        type: field.type || 'string',
        primary: name === '_id',
        nullable: field.nulls > 0 || field.seen < docs.length,
      }));
    });
  } catch (error) {
    if (error instanceof DatasourceError) throw error;
    const message =
      error instanceof Error ? redactSecrets(error.message) : 'MongoDB describe failed.';
    throw new DatasourceError(message, 502, 'DRIVER_ERROR');
  }
}
