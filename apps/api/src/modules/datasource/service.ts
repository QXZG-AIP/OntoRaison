import { checkReadonlySql, type MongoDocumentQuery } from '@ontology/shared';
import { StorageNotInitializedError } from '../../storage/errors.js';
import { getStore } from '../../storage/index.js';
import type { DatasourceRecord, Storage } from '../../storage/ports.js';
import {
  assertEncryptedCredential,
  decryptCredential,
  encryptCredential,
  isEncryptedCredential,
  isPasswordUnchanged,
  redactSecrets,
} from './crypto.js';
import {
  assertMongoDocumentQuery,
  executeMongoQuery,
  resolveMongoConnection,
} from './mongodb.js';
import { resolveSqliteDatasourcePath } from './sqlite.js';
import { classifyConnectionFailure } from './connectionDiagnostics.js';
import { parseQualifiedName } from './dialects.js';
import {
  describeTable,
  executeQuery,
  listDatabaseSchema,
  listTables,
  listViews,
  testDatasourceConnection,
  type DbObjectName,
  type DbTableColumn,
  type QueryResultSet,
} from './drivers.js';
import {
  DATASOURCE_TYPES,
  DatasourceError,
  PASSWORD_MASK,
  type DatasourceConnectionInput,
  type DatasourceInput,
  type DatasourcePublic,
  type DatasourceType,
  type DecryptedConnectionConfig,
  type QueryLanguage,
  type TestConnectionResult,
} from './types.js';

const DESCRIPTION_MAX = 200;
const ID_PREFIX = 'data-source-';

/** Replaces the old model-registry guard so the REST error body stays identical. */
function requireStore(): Storage {
  try {
    return getStore();
  } catch (error) {
    if (error instanceof StorageNotInitializedError) {
      throw new DatasourceError(
        'Datasource model is not registered. Ensure createModels() ran at startup.',
        500,
        'NOT_CONFIGURED',
      );
    }
    throw error;
  }
}

function isDatasourceType(value: string): value is DatasourceType {
  return (DATASOURCE_TYPES as readonly string[]).includes(value);
}

function normalizePortString(port: number | string | undefined): string | undefined {
  if (port == null || port === '') {
    return undefined;
  }
  return String(port).trim();
}

function parsePort(port: number | string | undefined): number {
  const value = typeof port === 'string' ? Number(port.trim()) : Number(port);
  return value;
}

function isUriMode(dbtype: DatasourceType, connection: DatasourceConnectionInput): boolean {
  return dbtype === 'mongodb' && Boolean(connection.uri?.trim());
}

async function nextDatasourceId(): Promise<string> {
  let max = 0;
  for (const id of await requireStore().datasources.listAllIds()) {
    const match = /^data-source-(\d+)$/.exec(id);
    if (match) {
      max = Math.max(max, Number(match[1]));
    }
  }
  return `${ID_PREFIX}${String(max + 1).padStart(3, '0')}`;
}

/**
 * The id is derived from the rows that already exist, so allocation and insert
 * must not interleave: two parallel creates would otherwise pick the same
 * number and one would hit the primary key. The lock is per process, which is
 * exactly the window the row scan leaves open.
 */
let datasourceIdQueue: Promise<unknown> = Promise.resolve();

function withDatasourceIdLock<T>(task: () => Promise<T>): Promise<T> {
  const run = datasourceIdQueue.then(task, task);
  datasourceIdQueue = run.catch(() => undefined);
  return run;
}

function validateInput(
  input: DatasourceInput,
  { requirePassword, hasStoredUri = false }: { requirePassword: boolean; hasStoredUri?: boolean },
) {
  if (!input.name?.trim()) {
    throw new DatasourceError('Name is required.', 400, 'INVALID_INPUT');
  }
  if (!isDatasourceType(input.dbtype)) {
    throw new DatasourceError('Invalid datasource type.', 400, 'INVALID_INPUT');
  }
  if (input.description != null && input.description.length > DESCRIPTION_MAX) {
    throw new DatasourceError(
      `Description must be at most ${DESCRIPTION_MAX} characters.`,
      400,
      'INVALID_INPUT',
    );
  }

  const connection = input.connection ?? {};
  if (input.dbtype === 'sqlite') {
    resolveSqliteDatasourcePath(connection.database);
    return;
  }
  if (input.dbtype === 'mongodb') {
    if (isUriMode(input.dbtype, connection)) {
      if (!connection.uri?.trim()) {
        throw new DatasourceError('MongoDB URI is required.', 400, 'INVALID_INPUT');
      }
      if (requirePassword && isPasswordUnchanged(connection.uri)) {
        throw new DatasourceError('MongoDB URI is required.', 400, 'INVALID_INPUT');
      }
      resolveMongoConnection(
        { type: 'mongodb', host: '', port: 0, dbname: '', username: '', password: '', uri: connection.uri.trim() },
        5000,
      );
      return;
    }
    if (hasStoredUri && !connection.host?.trim() && !connection.database?.trim()) {
      return;
    }
    if (!connection.host?.trim()) {
      throw new DatasourceError('Host is required.', 400, 'INVALID_INPUT');
    }
    if (connection.port != null && connection.port !== '') {
      const port = parsePort(connection.port);
      if (!Number.isFinite(port) || port <= 0 || port > 65535) {
        throw new DatasourceError('Port must be between 1 and 65535.', 400, 'INVALID_INPUT');
      }
    }
    if (!connection.database?.trim()) {
      throw new DatasourceError('Database name is required.', 400, 'INVALID_INPUT');
    }
    return;
  }

  if (!connection.host?.trim()) {
    throw new DatasourceError('Host is required.', 400, 'INVALID_INPUT');
  }
  const port = parsePort(connection.port);
  if (!Number.isFinite(port) || port <= 0 || port > 65535) {
    throw new DatasourceError('Port must be between 1 and 65535.', 400, 'INVALID_INPUT');
  }
  if (!connection.database?.trim()) {
    throw new DatasourceError('Database name is required.', 400, 'INVALID_INPUT');
  }
  if (requirePassword && !connection.username?.trim()) {
    throw new DatasourceError('Username is required.', 400, 'INVALID_INPUT');
  }
  if (requirePassword && (!connection.password || isPasswordUnchanged(connection.password))) {
    throw new DatasourceError('Password is required.', 400, 'INVALID_INPUT');
  }
}

type LeanConnection = {
  host?: string;
  port?: string;
  database?: string;
  schema?: string;
  username?: string;
  password?: string;
  authSource?: string;
  replicaSet?: string;
  tls?: boolean;
  uri?: string;
};

/** Read stored secret as plaintext; decrypt legacy `v1:` ciphertext if present. */
async function readStoredSecret(value: string | undefined): Promise<string> {
  if (!value) {
    return '';
  }
  if (!isEncryptedCredential(value)) {
    return value;
  }
  try {
    return await decryptCredential(value);
  } catch {
    return '';
  }
}

export async function toPublicDatasource(record: DatasourceRecord): Promise<DatasourcePublic> {
  const updatedAt = record.updatedAt.toISOString();
  const lastCheckedAt = record.lastCheckedAt ? record.lastCheckedAt.toISOString() : undefined;
  const hasUri = Boolean(record.connection.uri);
  const hasUsername = !hasUri && Boolean(record.connection.username);
  const hasPassword = !hasUri && Boolean(record.connection.password);

  return {
    id: record.id,
    name: record.name,
    description: record.description,
    dbtype: record.dbtype,
    connection: {
      host: record.connection.host,
      port: record.connection.port != null ? String(record.connection.port) : undefined,
      database: record.connection.database,
      schema: record.connection.schema,
      /** Never expose stored username over the API */
      username: hasUsername ? PASSWORD_MASK : undefined,
      /** Never expose stored password over the API */
      password: hasPassword ? PASSWORD_MASK : undefined,
      authSource: record.connection.authSource,
      replicaSet: record.connection.replicaSet,
      tls: record.connection.tls,
      /** Never expose stored URI (may contain credentials) over the API */
      uri: hasUri ? PASSWORD_MASK : undefined,
    },
    status: record.status ?? 'untested',
    lastCheckedAt,
    updatedAt,
  };
}

export async function listDatasources(): Promise<DatasourcePublic[]> {
  const docs = await requireStore().datasources.list();
  const result: DatasourcePublic[] = [];
  for (const item of docs) {
    result.push(await toPublicDatasource(item));
  }
  return result;
}

/** Name for the audit ring; '-' when the row is missing or storage is down. */
export async function lookupDatasourceName(id: string): Promise<string> {
  try {
    const row = await requireStore().datasources.findById(id);
    return row?.name ?? id;
  } catch {
    return id;
  }
}

export async function getDatasource(id: string): Promise<DatasourcePublic> {
  const found = await requireStore().datasources.findById(id);
  if (!found) {
    throw new DatasourceError('Datasource not found.', 404, 'NOT_FOUND');
  }
  return toPublicDatasource(found);
}

/**
 * Reuse an unchanged stored credential as-is, asserting it is already `v1:` ciphertext.
 * Plaintext leftovers are refused rather than re-persisted.
 */
function reuseStoredCredential(value: string | undefined, field: string): string | undefined {
  if (value == null) {
    return undefined;
  }
  assertEncryptedCredential(value, field);
  return value;
}

/** Persist connection credentials as `v1:` ciphertext; the API layer masks secrets on read. */
async function buildStoredConnection(
  input: DatasourceInput,
  existing?: LeanConnection,
): Promise<LeanConnection> {
  const connection = input.connection;
  if (input.dbtype === 'sqlite') {
    return { database: connection.database!.trim() };
  }
  if (input.dbtype === 'mongodb') {
    if (isUriMode(input.dbtype, connection)) {
      if (isPasswordUnchanged(connection.uri)) {
        return {
          uri: reuseStoredCredential(existing?.uri, 'connection.uri'),
          database: existing?.database,
          authSource: existing?.authSource,
          replicaSet: connection.replicaSet?.trim() || existing?.replicaSet,
          tls: connection.tls ?? existing?.tls,
        };
      }
      const uri = connection.uri!.trim();
      const resolved = resolveMongoConnection(
        { type: 'mongodb', host: '', port: 0, dbname: '', username: '', password: '', uri },
        5000,
      );
      return {
        uri: await encryptCredential(uri),
        database: resolved.database,
        authSource: resolved.options.authSource ?? connection.authSource?.trim(),
        replicaSet: resolved.options.replicaSet ?? connection.replicaSet?.trim(),
        tls: resolved.options.tls ?? connection.tls,
      };
    }
    if (existing?.uri && !connection.host?.trim() && !connection.database?.trim()) {
      return {
        uri: reuseStoredCredential(existing.uri, 'connection.uri'),
        database: existing.database,
        authSource: existing.authSource,
        replicaSet: connection.replicaSet?.trim() || existing.replicaSet,
        tls: connection.tls ?? existing.tls,
      };
    }

    const password = isPasswordUnchanged(connection.password)
      ? reuseStoredCredential(existing?.password, 'connection.password')
      : connection.password
        ? await encryptCredential(connection.password)
        : undefined;
    const username = isPasswordUnchanged(connection.username)
      ? reuseStoredCredential(existing?.username, 'connection.username')
      : connection.username?.trim()
        ? await encryptCredential(connection.username.trim())
        : undefined;

    return {
      host: connection.host?.trim(),
      port: normalizePortString(connection.port),
      database: connection.database?.trim(),
      username,
      password,
      authSource: connection.authSource?.trim() || existing?.authSource,
      replicaSet: connection.replicaSet?.trim() || existing?.replicaSet,
      tls: connection.tls ?? existing?.tls,
    };
  }

  const password = isPasswordUnchanged(connection.password)
    ? reuseStoredCredential(existing?.password, 'connection.password')
    : await encryptCredential(connection.password!);

  const username = isPasswordUnchanged(connection.username)
    ? reuseStoredCredential(existing?.username, 'connection.username')
    : await encryptCredential(connection.username!.trim());

  return {
    host: connection.host?.trim(),
    port: normalizePortString(connection.port),
    database: connection.database?.trim(),
    schema: connection.schema?.trim() || existing?.schema,
    username,
    password,
    authSource: connection.authSource?.trim() || undefined,
  };
}

export async function createDatasource(input: DatasourceInput): Promise<DatasourcePublic> {
  validateInput(input, { requirePassword: true });
  const store = requireStore().datasources;
  const name = input.name.trim();
  const existing = await store.findByName(name);
  if (existing) {
    throw new DatasourceError('A datasource with this name already exists.', 409, 'CONFLICT');
  }

  const doc = await withDatasourceIdLock(async () =>
    store.insert({
      id: await nextDatasourceId(),
      name,
      description: input.description?.trim() || undefined,
      dbtype: input.dbtype,
      connection: await buildStoredConnection(input),
      status: 'untested',
      lastCheckedAt: null,
    }),
  );

  return toPublicDatasource(doc);
}

export async function updateDatasource(
  id: string,
  input: DatasourceInput,
): Promise<DatasourcePublic> {
  const store = requireStore().datasources;
  const existing = await store.findById(id);
  if (!existing) {
    throw new DatasourceError('Datasource not found.', 404, 'NOT_FOUND');
  }
  validateInput(input, {
    requirePassword: false,
    hasStoredUri: Boolean(existing.connection.uri),
  });

  if (existing.dbtype === 'sqlite' && input.dbtype !== 'sqlite') {
    validateInput(input, { requirePassword: true });
  }

  const name = input.name.trim();
  const conflict = await store.findByName(name, id);
  if (conflict) {
    throw new DatasourceError('A datasource with this name already exists.', 409, 'CONFLICT');
  }

  const updated = await store.update(id, {
    name,
    description: input.description?.trim() || undefined,
    dbtype: input.dbtype,
    connection: await buildStoredConnection(input, existing.connection),
    ...(input.dbtype !== existing.dbtype ||
      (input.dbtype === 'sqlite' && input.connection.database?.trim() !== existing.connection.database)
      ? { status: 'untested', lastCheckedAt: null }
      : {}),
  });
  if (!updated) {
    throw new DatasourceError('Datasource not found.', 404, 'NOT_FOUND');
  }
  return toPublicDatasource(updated);
}

export async function deleteDatasource(id: string): Promise<{ deleted: true }> {
  const removed = await requireStore().datasources.remove(id);
  if (!removed) {
    throw new DatasourceError('Datasource not found.', 404, 'NOT_FOUND');
  }
  return { deleted: true };
}

function sqliteConfig(file: string | undefined): DecryptedConnectionConfig {
  return { type: 'sqlite', host: '', port: 0, dbname: file ?? '', username: '', password: '' };
}

async function resolveConnectionConfig(
  body: DatasourceInput & { id?: string },
): Promise<DecryptedConnectionConfig> {
  if (body.id) {
    const existing = await requireStore().datasources.findById(body.id);
    if (!existing) {
      throw new DatasourceError('Datasource not found.', 404, 'NOT_FOUND');
    }
    const conn = body.connection ?? {};
    if ((body.dbtype ?? existing.dbtype) === 'sqlite') {
      return sqliteConfig(conn.database ?? existing.connection.database);
    }
    if (existing.connection.uri || conn.uri?.trim()) {
      const uri = isPasswordUnchanged(conn.uri)
        ? await readStoredSecret(existing.connection.uri)
        : (conn.uri as string).trim();
      return {
        type: body.dbtype ?? existing.dbtype,
        host: '',
        port: 0,
        dbname: existing.connection.database || '',
        username: '',
        password: '',
        authSource: existing.connection.authSource,
        replicaSet: conn.replicaSet?.trim() || existing.connection.replicaSet,
        tls: conn.tls ?? existing.connection.tls,
        uri,
      };
    }
    return {
      type: body.dbtype ?? existing.dbtype,
      host: conn.host?.trim() || existing.connection.host || '',
      port: conn.port != null ? parsePort(conn.port) : parsePort(existing.connection.port),
      dbname: conn.database?.trim() || existing.connection.database || '',
      schema: conn.schema?.trim() || existing.connection.schema,
      username: isPasswordUnchanged(conn.username)
        ? await readStoredSecret(existing.connection.username)
        : conn.username?.trim() || '',
      password: isPasswordUnchanged(conn.password)
        ? await readStoredSecret(existing.connection.password)
        : (conn.password as string | undefined) || '',
      authSource: conn.authSource?.trim() || existing.connection.authSource,
      replicaSet: conn.replicaSet?.trim() || existing.connection.replicaSet,
      tls: conn.tls ?? existing.connection.tls,
    };
  }

  validateInput(body, { requirePassword: true });
  if (body.dbtype === 'sqlite') {
    return sqliteConfig(body.connection.database);
  }
  if (isUriMode(body.dbtype, body.connection)) {
    return {
      type: body.dbtype,
      host: '',
      port: 0,
      dbname: body.connection.database?.trim() || '',
      username: '',
      password: '',
      authSource: body.connection.authSource?.trim(),
      replicaSet: body.connection.replicaSet?.trim(),
      tls: body.connection.tls,
      uri: body.connection.uri?.trim(),
    };
  }
  return {
    type: body.dbtype,
    host: body.connection.host?.trim() || '',
    port: parsePort(body.connection.port),
    dbname: body.connection.database?.trim() || '',
    schema: body.connection.schema?.trim(),
    username: body.connection.username?.trim() || '',
    password: (body.connection.password as string | undefined) || '',
    authSource: body.connection.authSource?.trim(),
    replicaSet: body.connection.replicaSet?.trim(),
    tls: body.connection.tls,
  };
}

/** Loads a stored platform datasource by its unique name, with secrets decrypted. */
export async function loadDatasourceConfigByName(
  name: string,
): Promise<DecryptedConnectionConfig | null> {
  const existing = await requireStore().datasources.findByName(name.trim());
  if (!existing) {
    return null;
  }
  const connection = existing.connection;
  if (existing.dbtype === 'sqlite') {
    return sqliteConfig(connection.database);
  }
  if (connection.uri) {
    return {
      type: existing.dbtype,
      host: '',
      port: 0,
      dbname: connection.database || '',
      username: '',
      password: '',
      authSource: connection.authSource,
      replicaSet: connection.replicaSet,
      tls: connection.tls,
      uri: await readStoredSecret(connection.uri),
    };
  }
  return {
    type: existing.dbtype,
    host: connection.host || '',
    port: parsePort(connection.port),
    dbname: connection.database || '',
    schema: connection.schema,
    username: await readStoredSecret(connection.username),
    password: await readStoredSecret(connection.password),
    authSource: connection.authSource,
    replicaSet: connection.replicaSet,
    tls: connection.tls,
  };
}

/** Reads the live tables and columns of a stored datasource. */
export async function readDatasourceSchema(id: string) {
  const existing = await requireStore().datasources.findById(id);
  if (!existing) {
    throw new DatasourceError('Datasource not found.', 404, 'NOT_FOUND');
  }
  const config = await loadDatasourceConfigByName(existing.name);
  if (!config) {
    throw new DatasourceError('Datasource not found.', 404, 'NOT_FOUND');
  }
  try {
    return { tables: await listDatabaseSchema(config, 8000) };
  } catch (error) {
    const diagnosis = classifyConnectionFailure(error);
    const message =
      error instanceof Error ? redactSecrets(error.message) : 'Could not read schema.';
    throw new DatasourceError(
      diagnosis.code === 'UNKNOWN' ? message : diagnosis.message,
      502,
      'DRIVER_ERROR',
      diagnosis.hint,
      diagnosis.code,
    );
  }
}

export async function testDatasource(
  body: DatasourceInput & { id?: string },
): Promise<TestConnectionResult> {
  const config = await resolveConnectionConfig(body);
  let result: TestConnectionResult;
  try {
    result = await testDatasourceConnection(config);
  } catch (error) {
    const diagnosis = classifyConnectionFailure(error);
    result = {
      ok: false,
      code: diagnosis.code,
      message: diagnosis.message,
      hint: diagnosis.hint,
      detail: error instanceof Error ? redactSecrets(error.message) : undefined,
    };
  }

  /** A driver may report failure in the payload instead of throwing. */
  if (!result.ok && !result.code) {
    const diagnosis = classifyConnectionFailure(result.message);
    result = {
      ...result,
      code: diagnosis.code,
      message: diagnosis.message,
      hint: result.hint ?? diagnosis.hint,
      detail: result.message,
    };
  }

  if (body.id) {
    await requireStore().datasources.markTestResult(
      body.id,
      result.ok ? 'ok' : 'error',
      new Date(),
    );
  }

  return result;
}

// ── Read-only probing and querying ──────────────────────────────────────────

export const QUERY_DEFAULT_LIMIT = 2000;
export const QUERY_MAX_LIMIT = 5000;
export const QUERY_DEFAULT_TIMEOUT_SECONDS = 30;
export const QUERY_MAX_TIMEOUT_SECONDS = 120;

/** Probe metadata reads get a slightly larger budget than a connectivity test. */
const PROBE_TIMEOUT_MS = 8000;

export function clampQueryLimit(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return QUERY_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(numeric), QUERY_MAX_LIMIT);
}

export function clampQueryTimeoutSeconds(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return QUERY_DEFAULT_TIMEOUT_SECONDS;
  }
  return Math.min(Math.floor(numeric), QUERY_MAX_TIMEOUT_SECONDS);
}

/**
 * Strict counterpart of `loadDatasourceConfigByName` for the probe/query paths:
 * encrypted credentials must decrypt, and a missing key fails loudly instead of
 * silently turning into an empty password (design M8).
 */
export async function loadDatasourceConfigByIdStrict(
  id: string,
): Promise<DecryptedConnectionConfig> {
  const record = await requireStore().datasources.findById(id);
  if (!record) {
    throw new DatasourceError('Datasource not found.', 404, 'NOT_FOUND');
  }
  const connection = record.connection;
  if (record.dbtype === 'sqlite') {
    return sqliteConfig(connection.database);
  }
  const reveal = async (value: string | undefined): Promise<string> => {
    if (!value) {
      return '';
    }
    return isEncryptedCredential(value) ? await decryptCredential(value) : value;
  };

  if (connection.uri) {
    return {
      type: record.dbtype,
      host: '',
      port: 0,
      dbname: connection.database || '',
      username: '',
      password: '',
      authSource: connection.authSource,
      replicaSet: connection.replicaSet,
      tls: connection.tls,
      uri: await reveal(connection.uri),
    };
  }
  return {
    type: record.dbtype,
    host: connection.host || '',
    port: parsePort(connection.port),
    dbname: connection.database || '',
    username: await reveal(connection.username),
    password: await reveal(connection.password),
    authSource: connection.authSource,
    replicaSet: connection.replicaSet,
    tls: connection.tls,
  };
}

async function runProbeWithConfig<T>(
  config: DecryptedConnectionConfig,
  run: (config: DecryptedConnectionConfig) => Promise<T>,
): Promise<T> {
  try {
    return await run(config);
  } catch (error) {
    if (error instanceof DatasourceError) {
      throw error;
    }
    const diagnosis = classifyConnectionFailure(error);
    const message =
      error instanceof Error ? redactSecrets(error.message) : 'Datasource probe failed.';
    throw new DatasourceError(
      diagnosis.code === 'UNKNOWN' ? message : diagnosis.message,
      502,
      'DRIVER_ERROR',
      diagnosis.hint,
      diagnosis.code,
    );
  }
}

async function runProbe<T>(
  id: string,
  run: (config: DecryptedConnectionConfig) => Promise<T>,
): Promise<T> {
  return runProbeWithConfig(await loadDatasourceConfigByIdStrict(id), run);
}

export async function listDatasourceTables(
  id: string,
  namespace?: string,
): Promise<{ tables: DbObjectName[] }> {
  return {
    tables: await runProbe(id, (config) =>
      listTables(config, { namespace, timeoutMs: PROBE_TIMEOUT_MS }),
    ),
  };
}

export async function listDatasourceViews(
  id: string,
  namespace?: string,
): Promise<{ views: DbObjectName[] }> {
  return {
    views: await runProbe(id, (config) =>
      listViews(config, { namespace, timeoutMs: PROBE_TIMEOUT_MS }),
    ),
  };
}

export async function readDatasourceColumns(
  id: string,
  table: string,
  namespace?: string,
): Promise<{ table: DbObjectName; columns: DbTableColumn[] }> {
  const config = await loadDatasourceConfigByIdStrict(id);
  if (config.type === 'mongodb') {
    const columns = await runProbeWithConfig(config, (loaded) =>
      describeTable(loaded, table, { timeoutMs: PROBE_TIMEOUT_MS }),
    );
    return { table: { namespace: '', name: table }, columns };
  }
  const target = parseQualifiedName(table, namespace);
  const columns = await runProbeWithConfig(config, (loaded) =>
    describeTable(loaded, target.name, {
      namespace: target.namespace || undefined,
      timeoutMs: PROBE_TIMEOUT_MS,
    }),
  );
  return { table: target, columns };
}

/**
 * Executes one read-only query. The target datasource is loaded to resolve its
 * query language; SQL writes are still rejected before any target connection.
 */
export async function executeDatasourceQuery(
  id: string,
  input: {
    language?: QueryLanguage;
    sql?: string;
    document?: MongoDocumentQuery;
    limit?: number;
    timeoutSeconds?: number;
    namespace?: string;
  },
): Promise<QueryResultSet> {
  const record = await requireStore().datasources.findById(id);
  if (!record) {
    throw new DatasourceError('Datasource not found.', 404, 'NOT_FOUND');
  }

  const language = input.language ?? 'sql';
  if (language !== 'sql' && language !== 'mongodb') {
    throw new DatasourceError('language must be "sql" or "mongodb".', 400, 'INVALID_INPUT');
  }
  if (record.dbtype === 'oracle') {
    throw new DatasourceError(
      "Datasource type 'oracle' does not support queries.",
      400,
      'DATASOURCE_DBTYPE_UNSUPPORTED',
    );
  }

  const limit = clampQueryLimit(input.limit);
  const timeoutMs = clampQueryTimeoutSeconds(input.timeoutSeconds) * 1000;

  if (record.dbtype === 'mongodb') {
    if (language !== 'mongodb') {
      throw new DatasourceError(
        'MongoDB datasource requires language "mongodb" and a document query.',
        400,
        'QUERY_LANGUAGE_MISMATCH',
      );
    }
    if (input.sql !== undefined) {
      throw new DatasourceError(
        'sql is not allowed when language is "mongodb".',
        400,
        'INVALID_INPUT',
      );
    }
    const document = input.document;
    assertMongoDocumentQuery(document);
    return runProbe(id, (config) =>
      executeMongoQuery(config, document, { limit, timeoutMs }),
    );
  }

  if (language !== 'sql') {
    throw new DatasourceError(
      'SQL datasource requires language "sql".',
      400,
      'QUERY_LANGUAGE_MISMATCH',
    );
  }
  if (input.document !== undefined) {
    throw new DatasourceError(
      'document is only supported when language is "mongodb".',
      400,
      'INVALID_INPUT',
    );
  }
  if (typeof input.sql !== 'string') {
    throw new DatasourceError('SQL must be a string.', 400, 'INVALID_INPUT');
  }
  const sql = input.sql.trim();
  if (sql === '') {
    throw new DatasourceError('SQL is required.', 400, 'INVALID_INPUT');
  }
  const verdict = checkReadonlySql(sql);
  if (!verdict.ok) {
    throw new DatasourceError(verdict.reason, 400, 'READ_ONLY_VIOLATION');
  }
  return runProbe(id, (config) =>
    executeQuery(config, sql, { limit, timeoutMs, namespace: input.namespace }),
  );
}
