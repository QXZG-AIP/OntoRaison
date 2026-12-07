import { sqliteColumns, sqliteObjects, sqliteQuery, sqliteSchema, sqliteTest } from './sqlite.js';
import { mongoColumns, mongoListObjects, mongoTest } from './mongodb.js';
import { redactSecrets } from './crypto.js';
import {
  assertSafeIdentifier,
  clickhouseParams,
  columnsSql,
  defaultNamespace,
  parseQualifiedName,
  rowsToObjectNames,
  rowsToTableColumns,
  sqlFamilyOf,
  tablesSql,
  toQueryResult,
  viewsSql,
  withRowLimit,
  type DbObjectName,
  type DbTableColumn,
  type QueryResultSet,
} from './dialects.js';
import {
  DatasourceError,
  type DecryptedConnectionConfig,
  type DatasourceType,
  type TestConnectionResult,
} from './types.js';

const DEFAULT_TIMEOUT_MS = 5000;

type DriverModule = {
  test: (cfg: DecryptedConnectionConfig, timeoutMs: number) => Promise<TestConnectionResult>;
};

type SqlServerRequest = {
  input: (name: string, type: unknown, value: unknown) => SqlServerRequest;
  query: (command: string) => Promise<unknown>;
};

type SqlServerPool = {
  request: () => SqlServerRequest;
  close: () => Promise<void>;
};

type SqlServerModule = {
  connect: (config: unknown) => Promise<SqlServerPool>;
  NVarChar: unknown;
};

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

function failure(error: unknown): TestConnectionResult {
  const message =
    error instanceof Error ? redactSecrets(error.message) : 'Connection test failed.';
  return { ok: false, message };
}

/**
 * Builds the `options` passed to `pg`. The namespace is interpolated into a
 * server command-line setting, where a single space appends another `-c`
 * flag, so it is validated as a plain identifier first.
 */
function postgresOptions(namespace: string | undefined): { options?: string } {
  if (namespace === undefined || namespace.trim() === '') {
    return {};
  }
  return { options: `-c search_path=${assertSafeIdentifier(namespace, 'Schema name')}` };
}

/**
 * Prefer SSL. Some servers only have a `hostssl` pg_hba rule for the address
 * they actually see (often a node SNAT address), so a plaintext attempt is
 * rejected with "no encryption" even though the account and database are valid.
 * Certificate verification is off because these are internal deployments.
 * A server with no SSL, or a rule that rejects encrypted clients, falls back.
 */
function postgresClientConfig(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
  namespace: string | undefined,
  ssl: boolean,
): Record<string, unknown> {
  return {
    host: cfg.host,
    port: cfg.port,
    user: cfg.username,
    password: cfg.password,
    database: cfg.dbname,
    connectionTimeoutMillis: timeoutMs,
    statement_timeout: timeoutMs,
    ...postgresOptions(namespace),
    ...(ssl ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

function postgresSslRefused(error: unknown): boolean {
  const message = error instanceof Error ? error.message : '';
  return message.includes('does not support SSL') || message.includes('SSL encryption');
}

async function openPostgresClient(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
  namespace: string | undefined,
): Promise<PostgresClient> {
  const { Client } = await import('pg');
  const secure = new Client(
    postgresClientConfig(cfg, timeoutMs, namespace, true),
  ) as unknown as PostgresClient;
  try {
    await withTimeout(secure.connect(), timeoutMs, 'PostgreSQL');
    return secure;
  } catch (error) {
    await secure.end().catch(() => undefined);
    if (!postgresSslRefused(error)) {
      throw error;
    }
  }

  const plain = new Client(
    postgresClientConfig(cfg, timeoutMs, namespace, false),
  ) as unknown as PostgresClient;
  try {
    await withTimeout(plain.connect(), timeoutMs, 'PostgreSQL');
    return plain;
  } catch (error) {
    await plain.end().catch(() => undefined);
    throw error;
  }
}

async function testClickHouse(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
): Promise<TestConnectionResult> {
  const started = Date.now();
  try {
    const { createClient } = await import('@clickhouse/client');
    const protocol = cfg.protocol === 'https' ? 'https' : 'http';
    const client = createClient({
      url: `${protocol}://${cfg.host}:${cfg.port}`,
      username: cfg.username,
      password: cfg.password,
      database: cfg.dbname,
      request_timeout: timeoutMs,
    });
    try {
      await withTimeout(client.query({ query: 'SELECT 1', format: 'JSONEachRow' }), timeoutMs, 'ClickHouse');
      return { ok: true, message: 'Connection successful.', latencyMs: Date.now() - started };
    } finally {
      await client.close().catch(() => undefined);
    }
  } catch (error) {
    return failure(error);
  }
}

async function testMysql(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
): Promise<TestConnectionResult> {
  const started = Date.now();
  try {
    const mysql = await import('mysql2/promise');
    const connection = await withTimeout(
      mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.username,
        password: cfg.password,
        database: cfg.dbname,
        connectTimeout: timeoutMs,
      }),
      timeoutMs,
      'MySQL',
    );
    try {
      await withTimeout(connection.query('SELECT 1'), timeoutMs, 'MySQL query');
      return { ok: true, message: 'Connection successful.', latencyMs: Date.now() - started };
    } finally {
      await connection.end().catch(() => undefined);
    }
  } catch (error) {
    return failure(error);
  }
}

async function testPostgres(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
): Promise<TestConnectionResult> {
  const started = Date.now();
  let client: PostgresClient | undefined;
  try {
    client = await openPostgresClient(cfg, timeoutMs, cfg.schema);
    await withTimeout(client.query('SELECT 1'), timeoutMs, 'PostgreSQL query');
    return { ok: true, message: 'Connection successful.', latencyMs: Date.now() - started };
  } catch (error) {
    return failure(error);
  } finally {
    await client?.end().catch(() => undefined);
  }
}

async function testSqlServer(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
): Promise<TestConnectionResult> {
  const started = Date.now();
  try {
    const sql = await import('mssql');
    const pool = await withTimeout(
      sql.connect({
        server: cfg.host,
        port: cfg.port,
        user: cfg.username,
        password: cfg.password,
        database: cfg.dbname,
        options: {
          encrypt: cfg.protocol === 'https',
          trustServerCertificate: true,
        },
        connectionTimeout: timeoutMs,
        requestTimeout: timeoutMs,
      }),
      timeoutMs,
      'SQL Server',
    );
    try {
      await withTimeout(pool.request().query('SELECT 1 AS ok'), timeoutMs, 'SQL Server query');
      return { ok: true, message: 'Connection successful.', latencyMs: Date.now() - started };
    } finally {
      await pool.close().catch(() => undefined);
    }
  } catch (error) {
    return failure(error);
  }
}

const drivers: Record<DatasourceType, DriverModule> = {
  sqlite: {
    test: async (cfg) => {
      const start = Date.now();
      sqliteTest(cfg.dbname);
      return { ok: true, message: 'Connection successful.', latencyMs: Date.now() - start };
    },
  },
  clickhouse: { test: testClickHouse },
  mysql: { test: testMysql },
  postgresql: { test: testPostgres },
  sqlserver: { test: testSqlServer },
  doris: { test: testMysql },
  hive: { test: testMysql },
  oracle: {
    test: async () => ({
      ok: false,
      message: 'Oracle connection test is not implemented yet.',
    }),
  },
  mongodb: { test: mongoTest },
};

export async function testDatasourceConnection(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<TestConnectionResult> {
  const driver = drivers[cfg.type];
  if (!driver) {
    return { ok: false, message: `Unsupported datasource type: ${String(cfg.type)}` };
  }
  return driver.test(cfg, timeoutMs);
}

export type { DbObjectName, DbTableColumn, QueryResultSet } from './dialects.js';

export type ProbeOptions = { namespace?: string; timeoutMs?: number };

type MysqlConnection = {
  query: (sql: string, values?: readonly string[]) => Promise<[unknown, unknown]>;
  end: () => Promise<void>;
};

type PostgresClient = {
  connect: () => Promise<unknown>;
  query: (sql: string, values?: readonly string[]) => Promise<unknown>;
  end: () => Promise<void>;
};

type ClickHouseClient = {
  query: (options: unknown) => Promise<{ json: () => Promise<unknown> }>;
  close: () => Promise<void>;
};

function probeTimeout(opts?: ProbeOptions): number {
  return opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
}

async function withMysql<T>(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
  database: string | undefined,
  run: (connection: MysqlConnection) => Promise<T>,
): Promise<T> {
  const mysql = await import('mysql2/promise');
  const connection = (await withTimeout(
    mysql.createConnection({
      host: cfg.host,
      port: cfg.port,
      user: cfg.username,
      password: cfg.password,
      database: database ?? cfg.dbname,
      connectTimeout: timeoutMs,
    }),
    timeoutMs,
    'MySQL',
  )) as unknown as MysqlConnection;
  try {
    return await run(connection);
  } finally {
    await connection.end().catch(() => undefined);
  }
}

async function withPostgres<T>(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
  namespace: string | undefined,
  run: (client: PostgresClient) => Promise<T>,
): Promise<T> {
  const client = await openPostgresClient(cfg, timeoutMs, namespace);
  try {
    return await run(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function withClickHouse<T>(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
  database: string | undefined,
  run: (client: ClickHouseClient) => Promise<T>,
): Promise<T> {
  const { createClient } = await import('@clickhouse/client');
  const protocol = cfg.protocol === 'https' ? 'https' : 'http';
  const client = createClient({
    url: `${protocol}://${cfg.host}:${cfg.port}`,
    username: cfg.username,
    password: cfg.password,
    database: database ?? cfg.dbname,
    request_timeout: timeoutMs,
  }) as unknown as ClickHouseClient;
  try {
    return await run(client);
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function withSqlServer<T>(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number,
  run: (sql: SqlServerModule, pool: SqlServerPool) => Promise<T>,
): Promise<T> {
  const sql = (await import('mssql')).default as unknown as SqlServerModule;
  const pool = await withTimeout(
    sql.connect({
      server: cfg.host,
      port: cfg.port,
      user: cfg.username,
      password: cfg.password,
      database: cfg.dbname,
      options: {
        encrypt: cfg.protocol === 'https',
        trustServerCertificate: true,
      },
      connectionTimeout: timeoutMs,
      requestTimeout: timeoutMs,
    }),
    timeoutMs,
    'SQL Server',
  );
  try {
    return await run(sql, pool);
  } finally {
    await pool.close().catch(() => undefined);
  }
}

function asRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (row): row is Record<string, unknown> => typeof row === 'object' && row !== null,
  );
}

/**
 * ClickHouse reports an error raised mid-stream (for example a timeout) as a
 * normal row `{"exception": "Code: 159. ..."}` inside JSONEachRow output, so a
 * partial result would otherwise look like a successful query.
 */
function assertNoClickHouseException(rows: Record<string, unknown>[]): void {
  const failed = rows.find((row) => typeof row.exception === 'string');
  if (!failed) {
    return;
  }
  const message = failed.exception as string;
  throw new DatasourceError(redactSecrets(message), 502, 'DRIVER_ERROR');
}

function namesFromFields(value: unknown): { name: string; type: string }[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((field) => {
    const name = (field as { name?: unknown } | null)?.name;
    const text = typeof name === 'string' ? name.trim() : '';
    return text ? [{ name: text, type: '' }] : [];
  });
}

function namesFromFirstRow(rows: Record<string, unknown>[]): { name: string; type: string }[] {
  const first = rows[0];
  return first ? Object.keys(first).map((name) => ({ name, type: '' })) : [];
}

function runSqlServerQuery(
  sql: SqlServerModule,
  pool: SqlServerPool,
  template: { sql: string; params: readonly string[] },
): Promise<unknown> {
  const request = pool.request();
  template.params.forEach((value, index) => request.input(`p${index}`, sql.NVarChar, value));
  return request.query(template.sql);
}

/** Lists the tables of the datasource database (base tables only). */
export async function listTables(
  cfg: DecryptedConnectionConfig,
  opts: ProbeOptions = {},
): Promise<DbObjectName[]> {
  if (cfg.type === 'sqlite') return sqliteObjects(cfg.dbname, 'table', opts.namespace);
  if (cfg.type === 'mongodb') {
    return mongoListObjects(cfg, 'collection', { timeoutMs: probeTimeout(opts) });
  }
  const family = sqlFamilyOf(cfg.type);
  const timeoutMs = probeTimeout(opts);
  const namespace = opts.namespace ?? defaultNamespace(family, cfg);
  if (family === 'mysql') {
    return withMysql(cfg, timeoutMs, namespace, async (connection) => {
      const template = tablesSql(family, cfg.dbname, namespace);
      const [rows] = await withTimeout(
        connection.query(template.sql, template.params),
        timeoutMs,
        'MySQL tables',
      );
      return rowsToObjectNames(rows);
    });
  }
  if (family === 'postgresql') {
    return withPostgres(cfg, timeoutMs, namespace, async (client) => {
      const template = tablesSql(family, cfg.dbname, namespace);
      const result = await withTimeout(
        client.query(template.sql, template.params),
        timeoutMs,
        'PostgreSQL tables',
      );
      return rowsToObjectNames((result as { rows?: unknown }).rows);
    });
  }
  if (family === 'clickhouse') {
    return withClickHouse(cfg, timeoutMs, namespace, async (client) => {
      const template = tablesSql(family, cfg.dbname, namespace);
      const result = await withTimeout(
        client.query({
          query: template.sql,
          query_params: clickhouseParams([...template.params]),
          format: 'JSONEachRow',
        }),
        timeoutMs,
        'ClickHouse tables',
      );
      return rowsToObjectNames(await result.json());
    });
  }
  return withSqlServer(cfg, timeoutMs, async (sql, pool) => {
    const template = tablesSql(family, cfg.dbname, namespace);
    const result = await withTimeout(
      runSqlServerQuery(sql, pool, template),
      timeoutMs,
      'SQL Server tables',
    );
    return rowsToObjectNames((result as { recordset?: unknown }).recordset);
  });
}

/** Lists the views of the datasource database. */
export async function listViews(
  cfg: DecryptedConnectionConfig,
  opts: ProbeOptions = {},
): Promise<DbObjectName[]> {
  if (cfg.type === 'sqlite') return sqliteObjects(cfg.dbname, 'view', opts.namespace);
  if (cfg.type === 'mongodb') {
    return mongoListObjects(cfg, 'view', { timeoutMs: probeTimeout(opts) });
  }
  const family = sqlFamilyOf(cfg.type);
  const timeoutMs = probeTimeout(opts);
  const namespace = opts.namespace ?? defaultNamespace(family, cfg);
  if (family === 'mysql') {
    return withMysql(cfg, timeoutMs, namespace, async (connection) => {
      const template = viewsSql(family, cfg.dbname, namespace);
      const [rows] = await withTimeout(
        connection.query(template.sql, template.params),
        timeoutMs,
        'MySQL views',
      );
      return rowsToObjectNames(rows);
    });
  }
  if (family === 'postgresql') {
    return withPostgres(cfg, timeoutMs, namespace, async (client) => {
      const template = viewsSql(family, cfg.dbname, namespace);
      const result = await withTimeout(
        client.query(template.sql, template.params),
        timeoutMs,
        'PostgreSQL views',
      );
      return rowsToObjectNames((result as { rows?: unknown }).rows);
    });
  }
  if (family === 'clickhouse') {
    return withClickHouse(cfg, timeoutMs, namespace, async (client) => {
      const template = viewsSql(family, cfg.dbname, namespace);
      const result = await withTimeout(
        client.query({
          query: template.sql,
          query_params: clickhouseParams([...template.params]),
          format: 'JSONEachRow',
        }),
        timeoutMs,
        'ClickHouse views',
      );
      return rowsToObjectNames(await result.json());
    });
  }
  return withSqlServer(cfg, timeoutMs, async (sql, pool) => {
    const template = viewsSql(family, cfg.dbname, namespace);
    const result = await withTimeout(
      runSqlServerQuery(sql, pool, template),
      timeoutMs,
      'SQL Server views',
    );
    return rowsToObjectNames((result as { recordset?: unknown }).recordset);
  });
}

/** Reads one table's columns, including primary-key and nullability flags. */
export async function describeTable(
  cfg: DecryptedConnectionConfig,
  tableName: string,
  opts: ProbeOptions = {},
): Promise<DbTableColumn[]> {
  const trimmed = tableName.trim();
  if (!trimmed) {
    throw new DatasourceError('Table name is required.', 400, 'INVALID_INPUT');
  }
  if (cfg.type === 'sqlite') return sqliteColumns(cfg.dbname, trimmed, opts.namespace);
  if (cfg.type === 'mongodb') {
    return mongoColumns(cfg, trimmed, { timeoutMs: probeTimeout(opts) });
  }
  const family = sqlFamilyOf(cfg.type);
  const timeoutMs = probeTimeout(opts);
  const target = parseQualifiedName(trimmed, opts.namespace ?? defaultNamespace(family, cfg));
  if (family === 'mysql') {
    return withMysql(cfg, timeoutMs, target.namespace || undefined, async (connection) => {
      const template = columnsSql(family, cfg.dbname, target.namespace || undefined, target.name);
      const [rows] = await withTimeout(
        connection.query(template.sql, template.params),
        timeoutMs,
        'MySQL columns',
      );
      return rowsToTableColumns(rows, family);
    });
  }
  if (family === 'postgresql') {
    return withPostgres(cfg, timeoutMs, target.namespace || undefined, async (client) => {
      const template = columnsSql(family, cfg.dbname, target.namespace || undefined, target.name);
      const result = await withTimeout(
        client.query(template.sql, template.params),
        timeoutMs,
        'PostgreSQL columns',
      );
      return rowsToTableColumns((result as { rows?: unknown }).rows, family);
    });
  }
  if (family === 'clickhouse') {
    return withClickHouse(cfg, timeoutMs, target.namespace || undefined, async (client) => {
      const template = columnsSql(family, cfg.dbname, target.namespace || undefined, target.name);
      const result = await withTimeout(
        client.query({
          query: template.sql,
          query_params: clickhouseParams([...template.params]),
          format: 'JSONEachRow',
        }),
        timeoutMs,
        'ClickHouse columns',
      );
      return rowsToTableColumns(await result.json(), family);
    });
  }
  return withSqlServer(cfg, timeoutMs, async (sql, pool) => {
    const template = columnsSql(family, cfg.dbname, target.namespace || undefined, target.name);
    const result = await withTimeout(
      runSqlServerQuery(sql, pool, template),
      timeoutMs,
      'SQL Server columns',
    );
    return rowsToTableColumns((result as { recordset?: unknown }).recordset, family);
  });
}

export type DbColumn = {
  name: string;
  type: string;
};

function rowsToColumns(rows: unknown): DbColumn[] {
  if (!Array.isArray(rows)) {
    return [];
  }
  const out: DbColumn[] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) {
      continue;
    }
    const record = row as { name?: unknown; type?: unknown };
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    if (!name) {
      continue;
    }
    out.push({ name, type: typeof record.type === 'string' ? record.type.trim() : '' });
  }
  return out;
}

/**
 * Reads the live column names and types of one table.
 *
 * Data-binding writes call this to prove that every mapped column exists
 * before accepting the binding. An empty list means the table is missing or
 * has no columns; connection failures throw so the caller can report them.
 */
export async function listTableColumns(
  cfg: DecryptedConnectionConfig,
  tableName: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<DbColumn[]> {
  const table = tableName.trim();
  if (!table) {
    return [];
  }
  if (cfg.type === 'sqlite') return sqliteColumns(cfg.dbname, table);
  if (cfg.type === 'mongodb') {
    const columns = await mongoColumns(cfg, table, { timeoutMs });
    return columns.map(({ name, type }) => ({ name, type }));
  }
  if (cfg.type === 'mysql' || cfg.type === 'doris' || cfg.type === 'hive') {
    return withMysql(cfg, timeoutMs, undefined, async (connection) => {
      const [rows] = await withTimeout(
        connection.query(
          `SELECT COLUMN_NAME AS name, DATA_TYPE AS type
           FROM information_schema.COLUMNS
           WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`,
          [cfg.dbname, table],
        ),
        timeoutMs,
        'MySQL columns',
      );
      return rowsToColumns(rows);
    });
  }
  if (cfg.type === 'postgresql') {
    return withPostgres(cfg, timeoutMs, undefined, async (client) => {
      // Follow the connection's effective search_path when no schema is
      // configured; hard-coding 'public' misses the user's default schema
      // (e.g. "$user" -> demo).
      const schemaFilter = cfg.schema
        ? { predicate: 'table_schema = $1 AND table_name = $2', params: [cfg.schema, table] }
        : {
            predicate: 'table_schema = ANY(current_schemas(false)) AND table_name = $1',
            params: [table],
          };
      const result = await withTimeout(
        client.query(
          `SELECT column_name AS name, data_type AS type
           FROM information_schema.columns
           WHERE ${schemaFilter.predicate}`,
          schemaFilter.params,
        ),
        timeoutMs,
        'PostgreSQL columns',
      );
      return rowsToColumns((result as { rows?: unknown }).rows);
    });
  }
  if (cfg.type === 'clickhouse') {
    return withClickHouse(cfg, timeoutMs, undefined, async (client) => {
      const result = await withTimeout(
        client.query({
          query: `SELECT name, type FROM system.columns
                   WHERE database = {db:String} AND table = {table:String}`,
          query_params: { db: cfg.dbname, table },
          format: 'JSONEachRow',
        }),
        timeoutMs,
        'ClickHouse columns',
      );
      return rowsToColumns(await result.json());
    });
  }
  if (cfg.type === 'sqlserver') {
    return withSqlServer(cfg, timeoutMs, async (sql, pool) => {
      const request = pool.request();
      request.input('table', sql.NVarChar, table);
      request.input('catalog', sql.NVarChar, cfg.dbname);
      const result = await withTimeout(
        request.query(
          `SELECT COLUMN_NAME AS name, DATA_TYPE AS type
           FROM INFORMATION_SCHEMA.COLUMNS
           WHERE TABLE_NAME = @table AND TABLE_CATALOG = @catalog`,
        ),
        timeoutMs,
        'SQL Server columns',
      );
      return rowsToColumns((result as { recordset?: unknown }).recordset);
    });
  }
  throw new DatasourceError(
    `Cannot read columns for datasource type ${cfg.type}.`,
    400,
    'DATASOURCE_DBTYPE_UNSUPPORTED',
  );
}

/**
 * Executes one read-only statement with a hard row cap. Reads `limit + 1`
 * rows so truncation is reported without fetching the whole result.
 * The read-only guard itself lives in the service layer.
 */
export async function executeQuery(
  cfg: DecryptedConnectionConfig,
  sql: string,
  opts: { limit: number; timeoutMs?: number; namespace?: string },
): Promise<QueryResultSet> {
  if (!Number.isFinite(opts.limit) || opts.limit <= 0) {
    throw new DatasourceError('Row limit must be a positive number.', 400, 'INVALID_INPUT');
  }
  if (cfg.type === 'sqlite') return sqliteQuery(cfg.dbname, sql, { ...opts, timeoutMs: probeTimeout(opts) });
  const family = sqlFamilyOf(cfg.type);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const namespace = opts.namespace ?? defaultNamespace(family, cfg);
  const limited = withRowLimit(sql, family, opts.limit);
  if (family === 'mysql') {
    return withMysql(cfg, timeoutMs, namespace, async (connection) => {
      const [rows, fields] = await withTimeout(
        connection.query(limited),
        timeoutMs,
        'MySQL query',
      );
      return toQueryResult(
        namesFromFields(fields),
        asRows(rows),
        opts.limit,
      );
    });
  }
  if (family === 'postgresql') {
    return withPostgres(cfg, timeoutMs, namespace, async (client) => {
      const result = (await withTimeout(
        client.query(limited),
        timeoutMs,
        'PostgreSQL query',
      )) as { rows?: unknown; fields?: unknown };
      return toQueryResult(
        namesFromFields(result.fields),
        asRows(result.rows),
        opts.limit,
      );
    });
  }
  if (family === 'clickhouse') {
    return withClickHouse(cfg, timeoutMs, namespace, async (client) => {
      const result = await withTimeout(
        client.query({
          query: limited,
          format: 'JSONEachRow',
          clickhouse_settings: { max_execution_time: Math.ceil(timeoutMs / 1000) },
        }),
        timeoutMs,
        'ClickHouse query',
      );
      const rows = asRows(await result.json());
      assertNoClickHouseException(rows);
      return toQueryResult(namesFromFirstRow(rows), rows, opts.limit);
    });
  }
  return withSqlServer(cfg, timeoutMs, async (sql, pool) => {
    const result = await withTimeout(
      pool.request().query(limited),
      timeoutMs,
      'SQL Server query',
    );
    const rows = asRows((result as { recordset?: unknown }).recordset);
    return toQueryResult(namesFromFirstRow(rows), rows, opts.limit);
  });
}

export type DbSchemaColumn = {
  name: string;
  type: string;
  primary: boolean;
};

export type DbSchemaTable = {
  name: string;
  columns: DbSchemaColumn[];
};

type SchemaRow = {
  tableName?: unknown;
  name?: unknown;
  type?: unknown;
  columnKey?: unknown;
};

function rowsToSchema(rows: unknown): DbSchemaTable[] {
  if (!Array.isArray(rows)) {
    return [];
  }
  const tables = new Map<string, DbSchemaTable>();
  for (const row of rows) {
    const record = row as SchemaRow;
    const tableName = typeof record.tableName === 'string' ? record.tableName.trim() : '';
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    if (!tableName || !name) {
      continue;
    }
    const type = typeof record.type === 'string' ? record.type.trim() : '';
    const key = record.columnKey;
    const primary = key === 'PRI' || key === 1 || key === '1' || key === true;
    const table = tables.get(tableName) ?? { name: tableName, columns: [] };
    const existing = table.columns.find((column) => column.name === name);
    if (existing) {
      existing.primary = existing.primary || primary;
    } else {
      table.columns.push({ name, type, primary });
    }
    tables.set(tableName, table);
  }
  return [...tables.values()];
}

/** Reads every table and column in the datasource database, including primary-key flags. */
export async function listDatabaseSchema(
  cfg: DecryptedConnectionConfig,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<DbSchemaTable[]> {
  if (cfg.type === 'sqlite') return sqliteSchema(cfg.dbname);
  if (cfg.type === 'mongodb') {
    const objects = await mongoListObjects(cfg, 'collection', { timeoutMs });
    return objects.map(({ name }) => ({ name, columns: [] }));
  }
  if (cfg.type === 'mysql' || cfg.type === 'doris' || cfg.type === 'hive') {
    const mysql = await import('mysql2/promise');
    const connection = await withTimeout(
      mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.username,
        password: cfg.password,
        database: cfg.dbname,
        connectTimeout: timeoutMs,
      }),
      timeoutMs,
      'MySQL',
    );
    try {
      const [rows] = await withTimeout(
        connection.query(
          `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS name, DATA_TYPE AS type, COLUMN_KEY AS columnKey
           FROM information_schema.COLUMNS
           WHERE TABLE_SCHEMA = ?
           ORDER BY TABLE_NAME, ORDINAL_POSITION`,
          [cfg.dbname],
        ),
        timeoutMs,
        'MySQL schema',
      );
      return rowsToSchema(rows);
    } finally {
      await connection.end().catch(() => undefined);
    }
  }
  if (cfg.type === 'postgresql') {
    const client = await openPostgresClient(cfg, timeoutMs, cfg.schema);
    try {
      // Follow the connection's effective search_path when no schema is configured;
      // hard-coding 'public' misses the user's default schema (e.g. "$user" -> demo).
      const schemaFilter = cfg.schema
        ? { predicate: 'c.table_schema = $1', params: [cfg.schema] }
        : { predicate: 'c.table_schema = ANY(current_schemas(false))', params: [] };
      const result = await withTimeout(
        client.query(
          `SELECT c.table_name AS "tableName", c.column_name AS name, c.data_type AS type,
                  CASE WHEN tc.constraint_type = 'PRIMARY KEY' THEN 'PRI' ELSE '' END AS "columnKey"
           FROM information_schema.columns c
           LEFT JOIN information_schema.key_column_usage kcu
             ON kcu.table_schema = c.table_schema
            AND kcu.table_name = c.table_name
            AND kcu.column_name = c.column_name
           LEFT JOIN information_schema.table_constraints tc
             ON tc.constraint_schema = kcu.constraint_schema
            AND tc.constraint_name = kcu.constraint_name
            AND tc.constraint_type = 'PRIMARY KEY'
           WHERE ${schemaFilter.predicate}
           ORDER BY c.table_name, c.ordinal_position`,
          schemaFilter.params,
        ),
        timeoutMs,
        'PostgreSQL schema',
      );
      return rowsToSchema((result as { rows?: unknown }).rows);
    } finally {
      await client.end().catch(() => undefined);
    }
  }
  if (cfg.type === 'clickhouse') {
    const { createClient } = await import('@clickhouse/client');
    const protocol = cfg.protocol === 'https' ? 'https' : 'http';
    const client = createClient({
      url: `${protocol}://${cfg.host}:${cfg.port}`,
      username: cfg.username,
      password: cfg.password,
      database: cfg.dbname,
      request_timeout: timeoutMs,
    });
    try {
      const result = await withTimeout(
        client.query({
          query: `SELECT table AS tableName, name, type, is_in_primary_key AS columnKey
                   FROM system.columns
                   WHERE database = {db:String}`,
          query_params: { db: cfg.dbname },
          format: 'JSONEachRow',
        }),
        timeoutMs,
        'ClickHouse schema',
      );
      return rowsToSchema(await result.json());
    } finally {
      await client.close().catch(() => undefined);
    }
  }
  if (cfg.type === 'sqlserver') {
    const sql = (await import('mssql')).default as unknown as SqlServerModule;
    const pool = await withTimeout(
      sql.connect({
        server: cfg.host,
        port: cfg.port,
        user: cfg.username,
        password: cfg.password,
        database: cfg.dbname,
        options: {
          encrypt: cfg.protocol === 'https',
          trustServerCertificate: true,
        },
        connectionTimeout: timeoutMs,
        requestTimeout: timeoutMs,
      }),
      timeoutMs,
      'SQL Server',
    );
    try {
      const request = pool.request();
      request.input('catalog', sql.NVarChar, cfg.dbname);
      const result = await withTimeout(
        request.query(
          `SELECT c.TABLE_NAME AS tableName, c.COLUMN_NAME AS name, c.DATA_TYPE AS type,
                  CASE WHEN tc.CONSTRAINT_TYPE = 'PRIMARY KEY' THEN 'PRI' ELSE '' END AS columnKey
           FROM INFORMATION_SCHEMA.COLUMNS c
           LEFT JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
             ON kcu.TABLE_CATALOG = c.TABLE_CATALOG
            AND kcu.TABLE_NAME = c.TABLE_NAME
            AND kcu.COLUMN_NAME = c.COLUMN_NAME
           LEFT JOIN INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
             ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
            AND tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
           WHERE c.TABLE_CATALOG = @catalog`,
        ),
        timeoutMs,
        'SQL Server schema',
      );
      return rowsToSchema((result as { recordset?: unknown }).recordset);
    } finally {
      await pool.close().catch(() => undefined);
    }
  }
  throw new DatasourceError(
    `Cannot read schema for datasource type ${cfg.type}.`,
    400,
    'DATASOURCE_DBTYPE_UNSUPPORTED',
  );
}
