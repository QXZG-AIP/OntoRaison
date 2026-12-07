import { Binary, Decimal128, Long, MongoClient, ObjectId } from 'mongodb';
import type { Db, Document, Filter, MongoClientOptions, Sort } from 'mongodb';
import type { MongoDocumentQuery } from '@ontology/shared';
import { redactSecrets } from './crypto.js';
import { toQueryResult } from './dialects.js';
import type { DbObjectName, DbTableColumn, QueryResultSet } from './dialects.js';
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

const FORBIDDEN_DOCUMENT_KEYS: Record<string, true> = {
  $out: true,
  $merge: true,
  $where: true,
  $function: true,
  $accumulator: true,
};

export function assertMongoDocumentQuery(
  document: MongoDocumentQuery | undefined,
): asserts document is MongoDocumentQuery {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    throw new DatasourceError('document must be an object.', 400, 'INVALID_INPUT');
  }
  const value = document as MongoDocumentQuery;
  if (typeof value.collection !== 'string' || value.collection.trim() === '') {
    throw new DatasourceError('document.collection is required.', 400, 'INVALID_INPUT');
  }
  if (value.pipeline !== undefined) {
    if (
      !Array.isArray(value.pipeline) ||
      value.pipeline.some(
        (stage) => typeof stage !== 'object' || stage === null || Array.isArray(stage),
      )
    ) {
      throw new DatasourceError(
        'document.pipeline must be an array of objects.',
        400,
        'INVALID_INPUT',
      );
    }
    if (value.filter !== undefined || value.projection !== undefined || value.sort !== undefined) {
      throw new DatasourceError(
        'document.pipeline cannot be combined with filter, projection, or sort.',
        400,
        'INVALID_INPUT',
      );
    }
  }
  for (const field of ['filter', 'projection', 'sort'] as const) {
    const fieldValue = value[field];
    if (
      fieldValue !== undefined &&
      (typeof fieldValue !== 'object' || fieldValue === null || Array.isArray(fieldValue))
    ) {
      throw new DatasourceError(`document.${field} must be an object.`, 400, 'INVALID_INPUT');
    }
  }
  if (value.sort !== undefined) {
    if (Object.values(value.sort).some((direction) => direction !== 1 && direction !== -1)) {
      throw new DatasourceError('document.sort values must be 1 or -1.', 400, 'INVALID_INPUT');
    }
  }
  if (value.limit !== undefined && (!Number.isInteger(value.limit) || value.limit <= 0)) {
    throw new DatasourceError('document.limit must be a positive integer.', 400, 'INVALID_INPUT');
  }
}

export function assertMongoReadOnlyDocument(document: MongoDocumentQuery): void {
  const roots: unknown[] = document.pipeline ?? [
    document.filter,
    document.projection,
    document.sort,
  ];
  const stack: unknown[] = roots.filter((root) => root !== undefined);
  while (stack.length > 0) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      stack.push(...node);
      continue;
    }
    if (typeof node !== 'object' || node === null) {
      continue;
    }
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (FORBIDDEN_DOCUMENT_KEYS[key]) {
        throw new DatasourceError(
          `Document query rejected: ${key} is not allowed in a read-only query.`,
          400,
          'READ_ONLY_VIOLATION',
        );
      }
      stack.push(value);
    }
  }
}

function mongoColumnsFromRows(
  rows: Record<string, unknown>[],
): { name: string; type: string }[] {
  const types = new Map<string, string>();
  for (const row of rows) {
    for (const [name, value] of Object.entries(row)) {
      const current = types.get(name);
      if (current === undefined) {
        types.set(name, value === null || value === undefined ? '' : mongoFieldType(value));
      } else if (current === '' && value !== null && value !== undefined) {
        types.set(name, mongoFieldType(value));
      }
    }
  }
  return [...types.entries()].map(([name, type]) => ({ name, type }));
}

function normalizeMongoValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return value;
    if (Number.isNaN(value)) return 'NaN';
    return value > 0 ? 'Infinity' : '-Infinity';
  }
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof ObjectId) return value.toHexString();
  if (value instanceof Decimal128) return value.toString();
  if (value instanceof Binary) return value.toString('base64');
  if (Long.isLong(value)) return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value.toString('base64');
  if (Array.isArray(value)) return value.map(normalizeMongoValue);
  if (value instanceof RegExp) return value.toString();
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      out[key] = normalizeMongoValue(child);
    }
    return out;
  }
  return String(value);
}

function normalizeMongoDocument(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = normalizeMongoValue(value);
  }
  return out;
}

export async function executeMongoQuery(
  cfg: DecryptedConnectionConfig,
  document: MongoDocumentQuery,
  opts: { limit: number; timeoutMs?: number },
): Promise<QueryResultSet> {
  assertMongoDocumentQuery(document);
  assertMongoReadOnlyDocument(document);
  if (!Number.isFinite(opts.limit) || opts.limit <= 0) {
    throw new DatasourceError('Row limit must be a positive number.', 400, 'INVALID_INPUT');
  }

  const timeoutMs = opts.timeoutMs ?? 5000;
  const limit = Math.min(opts.limit, document.limit ?? opts.limit);
  const fetchLimit = limit + 1;
  try {
    return await withMongo(cfg, timeoutMs, async (db) => {
      const collection = db.collection(document.collection.trim());
      let rawRows: Record<string, unknown>[];
      if (document.pipeline) {
        const pipeline = document.pipeline.map((stage) => ({ ...stage })) as Document[];
        const last = pipeline[pipeline.length - 1];
        if (last && typeof last.$limit === 'number' && last.$limit > fetchLimit) {
          pipeline[pipeline.length - 1] = { ...last, $limit: fetchLimit };
        } else if (!(last && typeof last.$limit === 'number')) {
          pipeline.push({ $limit: fetchLimit });
        }
        rawRows = (await collection
          .aggregate(pipeline, { maxTimeMS: timeoutMs })
          .toArray()) as Record<string, unknown>[];
      } else {
        rawRows = (await collection
          .find((document.filter ?? {}) as Filter<Document>, {
            projection: document.projection as Document | undefined,
            sort: document.sort as Sort | undefined,
            limit: fetchLimit,
            maxTimeMS: timeoutMs,
          })
          .toArray()) as Record<string, unknown>[];
      }
      return toQueryResult(
        mongoColumnsFromRows(rawRows),
        rawRows.map(normalizeMongoDocument),
        limit,
      );
    });
  } catch (error) {
    if (error instanceof DatasourceError) throw error;
    const message =
      error instanceof Error ? redactSecrets(error.message) : 'MongoDB query failed.';
    throw new DatasourceError(message, 502, 'DRIVER_ERROR');
  }
}
