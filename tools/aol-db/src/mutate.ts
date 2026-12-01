import { createHash } from 'node:crypto';
import pg, { type Client, type ClientConfig } from 'pg';
import { AolDbError } from './client.js';
import type { DatasourceSummary } from './types.js';

type Scalar = string | number | boolean | null;
type Fields = Record<string, Scalar>;
type Operation = 'insert' | 'update' | 'delete';
type MutationRow = { key: Fields; values: Fields };
type Plan = { schema: string; table: string; operation: Operation; rows: MutationRow[] };
type RowVersion = { key: string[]; table_oid: string; version: string };

function reject(code: string, message: string): never {
  throw new AolDbError(message, code, 1);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !value.includes('\0') && Buffer.byteLength(value) <= 63;
}

function quote(name: string): string {
  return '"' + name.replaceAll('"', '""') + '"';
}

function fields(input: unknown, label: string, allowNull: boolean): Fields {
  if (!record(input) || Object.keys(input).length === 0) {
    reject('INVALID_PLAN', `${label} must be a nonempty object.`);
  }
  const entries: [string, Scalar][] = [];
  for (const name of Object.keys(input).sort()) {
    const value = input[name];
    if (!identifier(name) || !(
      (value === null && allowNull) ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)))
    )) {
      reject('INVALID_PLAN', `${label} needs valid column names and scalar JSON values. Encode large numbers as strings.`);
    }
    entries.push([name, value]);
  }
  return Object.fromEntries(entries);
}

export function parseMutationPlan(text: string): Plan {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return reject('INVALID_PLAN', 'The plan must be valid JSON.');
  }
  if (!record(input) || !identifier(input.schema) || !identifier(input.table) ||
      (input.operation !== 'insert' && input.operation !== 'update' && input.operation !== 'delete') ||
      !Array.isArray(input.rows) || input.rows.length === 0 || input.rows.length > 500 ||
      Object.keys(input).some((key) => !['schema', 'table', 'operation', 'rows'].includes(key))) {
    return reject('INVALID_PLAN', 'Specify schema, table, operation (insert, update, or delete), and 1–500 rows.');
  }
  const operation = input.operation;
  const seen = new Set<string>();
  const rows = input.rows.map((row: unknown, index): MutationRow => {
    const label = `rows[${index}]`;
    if (!record(row) || Object.keys(row).some((key) => !['key', 'values'].includes(key))) {
      return reject('INVALID_PLAN', `${label} must contain key and, for insert or update, values.`);
    }
    const key = fields(row.key, `${label}.key`, false);
    if (operation === 'delete' && 'values' in row) {
      return reject('INVALID_PLAN', `${label}.values is only valid for insert and update.`);
    }
    const values = operation === 'delete' ? {} :
      operation === 'insert' && !('values' in row) ? {} : fields(row.values, `${label}.values`, true);
    if (Object.keys(values).some((name) => Object.hasOwn(key, name))) {
      return reject('INVALID_PLAN', `${label}.values cannot include primary-key columns.`);
    }
    const identity = JSON.stringify(key);
    if (seen.has(identity)) {
      return reject('INVALID_PLAN', 'The same primary key occurs more than once.');
    }
    seen.add(identity);
    return { key, values };
  });
  return { schema: input.schema, table: input.table, operation, rows };
}

function writeConfig(source: DatasourceSummary, endpoint: string | undefined, timeoutMs: number): ClientConfig {
  if (source.dbtype !== 'postgresql') {
    return reject('WRITE_DIALECT_UNSUPPORTED', 'The mutation command supports PostgreSQL.');
  }
  if (!endpoint) {
    return reject('WRITE_CONNECTION_REQUIRED', 'Configure AOL_DB_WRITE_URL using the PostgreSQL write account.');
  }
  let target: ClientConfig;
  try {
    const url = new URL(endpoint);
    const sslmode = url.searchParams.get('sslmode') ?? 'verify-full';
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username ||
        !url.password || !/^\/[^/]+$/.test(url.pathname) || url.hash ||
        !['verify-full', 'disable'].includes(sslmode) || [...url.searchParams].length > Number(url.searchParams.has('sslmode'))) {
      throw new Error();
    }
    target = {
      host: url.hostname.replace(/^\[|\]$/g, '').toLowerCase(),
      port: Number(url.port || '5432'),
      database: decodeURIComponent(url.pathname.slice(1)),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      ssl: sslmode === 'verify-full' ? { rejectUnauthorized: true } : false,
    };
  } catch {
    return reject('INVALID_WRITE_CONNECTION', 'Use a PostgreSQL URL with a user, password, host, database, and optional sslmode=verify-full or disable.');
  }
  if (target.host !== source.connection.host?.trim().replace(/^\[|\]$/g, '').toLowerCase() ||
      target.port !== Number(source.connection.port || '5432') ||
      target.database !== source.connection.database) {
    return reject('WRITE_TARGET_MISMATCH', 'The write URL host, port and database must match the selected registered connection.');
  }
  return {
    ...target,
    application_name: 'aol-db mutate',
    connectionTimeoutMillis: timeoutMs,
    statement_timeout: timeoutMs,
    lock_timeout: Math.min(timeoutMs, 5000),
    idle_in_transaction_session_timeout: timeoutMs,
  };
}

async function tableMetadata(client: Client, plan: Plan) {
  const table = `${quote(plan.schema)}.${quote(plan.table)}`;
  const result = await client.query<{
    oid: string;
    kind: string;
    primary_key: string[];
    writable_columns: string[];
  }>(`
    SELECT c.oid::text AS oid, c.relkind AS kind,
      ARRAY(
        SELECT a.attname::text
        FROM pg_catalog.pg_index i
        CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, position)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
        WHERE i.indrelid = c.oid AND i.indisprimary AND i.indisvalid AND k.position <= i.indnkeyatts
        ORDER BY k.position
      ) AS primary_key,
      ARRAY(
        SELECT a.attname::text FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
      ) AS writable_columns
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind IN ('r', 'p')
      AND c.relpersistence <> 't' AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  `, [plan.schema, plan.table]);
  const metadata = result.rows[0];
  if (!metadata || metadata.primary_key.length === 0) {
    return reject('INVALID_WRITE_TARGET', 'The target must be a persistent base table with a primary key.');
  }
  const primaryKey = metadata.primary_key;
  for (const row of plan.rows) {
    if (Object.keys(row.key).length !== primaryKey.length ||
        primaryKey.some((name) => !Object.hasOwn(row.key, name))) {
      return reject('INVALID_PLAN', 'Each key must contain exactly the columns of the database primary key.');
    }
    if (Object.keys(row.values).some((name) => !metadata.writable_columns.includes(name))) {
      return reject('INVALID_PLAN', 'Each value column must exist and accept an explicit value.');
    }
  }
  return { table, target: metadata.kind === 'p' ? table : `ONLY ${table}`, primaryKey, oid: metadata.oid };
}

type TableMetadata = Awaited<ReturnType<typeof tableMetadata>>;

function bind(parameters: Scalar[], value: Scalar): string {
  parameters.push(value);
  return `$${parameters.length}`;
}

function keyPredicate(key: Fields, primaryKey: string[], parameters: Scalar[]): string {
  return primaryKey.map((column) => `t.${quote(column)} = ${bind(parameters, key[column])}`).join(' AND ');
}

async function snapshot(client: Client, plan: Plan, metadata: TableMetadata): Promise<(RowVersion | null)[]> {
  const keys = metadata.primaryKey.map((name) => `t.${quote(name)}::text`).join(', ');
  const versions: (RowVersion | null)[] = [];
  const seen = new Set<string>();
  for (const [index, row] of plan.rows.entries()) {
    const parameters: Scalar[] = [];
    const predicate = keyPredicate(row.key, metadata.primaryKey, parameters);
    const { rows } = await client.query<RowVersion>(`
      SELECT ARRAY[${keys}] AS key, t.tableoid::text AS table_oid, t.xmin::text AS version
      FROM ${metadata.target} AS t WHERE ${predicate} LIMIT 2
    `, parameters);
    if (rows.length !== (plan.operation === 'insert' ? 0 : 1)) {
      return reject('WRITE_PRECONDITION_FAILED', `Row ${index + 1} ${plan.operation === 'insert' ? 'already exists' : 'did not match exactly one visible row'}.`);
    }
    const version = rows[0] ?? null;
    if (version) {
      const identity = JSON.stringify([version.table_oid, version.key]);
      if (seen.has(identity)) {
        return reject('INVALID_PLAN', 'Multiple keys resolve to the same database row.');
      }
      seen.add(identity);
    }
    versions.push(version);
  }
  return versions;
}

async function writeRow(client: Client, operation: Operation, row: MutationRow, metadata: TableMetadata, version: RowVersion | null) {
  const parameters: Scalar[] = [];
  let sql: string;
  if (operation === 'insert') {
    const entries = [...Object.entries(row.key), ...Object.entries(row.values)];
    const columns = entries.map(([column]) => quote(column)).join(', ');
    const placeholders = entries.map(([, value]) => bind(parameters, value)).join(', ');
    sql = `INSERT INTO ${metadata.table} (${columns}) VALUES (${placeholders})`;
  } else {
    const change = operation === 'update'
      ? `UPDATE ${metadata.target} AS t SET ${Object.entries(row.values).map(([column, value]) => `${quote(column)} = ${bind(parameters, value)}`).join(', ')}`
      : `DELETE FROM ${metadata.target} AS t`;
    const predicate = keyPredicate(row.key, metadata.primaryKey, parameters);
    sql = `${change} WHERE ${predicate} AND t.tableoid = ${bind(parameters, version!.table_oid)} AND t.xmin = ${bind(parameters, version!.version)}`;
  }
  const result = await client.query(sql, parameters);
  if (result.rowCount !== 1) {
    return reject('WRITE_PRECONDITION_FAILED', 'A write did not affect exactly one row. The transaction was not committed.');
  }
}

async function verify(client: Client, plan: Plan, metadata: TableMetadata) {
  for (const row of plan.rows) {
    const parameters: Scalar[] = [];
    const predicate = keyPredicate(row.key, metadata.primaryKey, parameters);
    const matches = Object.entries(row.values)
      .map(([column, value]) => `t.${quote(column)} IS NOT DISTINCT FROM ${bind(parameters, value)}`)
      .join(' AND ') || 'TRUE';
    const result = await client.query<{ matches: boolean }>(`
      SELECT (${matches}) AS matches FROM ${metadata.target} AS t WHERE ${predicate} LIMIT 2
    `, parameters);
    if (plan.operation === 'delete' ? result.rows.length !== 0 :
        result.rows.length !== 1 || !result.rows[0].matches) {
      return reject('WRITE_VERIFY_FAILED', 'The rows did not have the planned final state. The transaction was not committed.');
    }
  }
}

export async function mutatePostgres(
  source: DatasourceSummary,
  plan: Plan,
  options: { endpoint?: string; timeoutMs: number; expectedPreview?: string },
) {
  const config = writeConfig(source, options.endpoint, options.timeoutMs);
  const client = new pg.Client(config);
  // An idle connection failure is also surfaced by the next query or COMMIT.
  client.on('error', () => {});
  const apply = options.expectedPreview !== undefined;
  let commitStarted = false;
  try {
    await client.connect();
    await client.query(`BEGIN ISOLATION LEVEL REPEATABLE READ ${apply ? 'READ WRITE' : 'READ ONLY'}`);
    await client.query('SET LOCAL search_path TO pg_catalog');
    const metadata = await tableMetadata(client, plan);
    const versions = await snapshot(client, plan, metadata);
    const preview = createHash('sha256').update(JSON.stringify([
      source.id, source.name, config.host, config.port, config.database, config.user, metadata.oid, plan, versions,
    ])).digest('hex');
    const scope = { connection: source.name, schema: plan.schema, table: plan.table, operation: plan.operation };
    if (!apply) {
      await client.query('ROLLBACK');
      return { status: 'preview', ...scope, plannedRows: plan.rows.length, preview };
    }
    if (preview !== options.expectedPreview) {
      return reject('WRITE_PREVIEW_CHANGED', 'The plan, write account, target, or row versions changed. Preview again.');
    }
    for (const [index, row] of plan.rows.entries()) {
      await writeRow(client, plan.operation, row, metadata, versions[index]);
    }
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
    await verify(client, plan, metadata);
    commitStarted = true;
    const result = await client.query('COMMIT');
    if (result.command !== 'COMMIT') {
      return reject('WRITE_ROLLED_BACK', 'PostgreSQL did not commit the transaction.');
    }
    return { status: 'committed', ...scope, affectedRows: plan.rows.length };
  } catch (error) {
    if (error instanceof AolDbError) throw error;
    if (commitStarted) {
      return reject('WRITE_OUTCOME_UNKNOWN', 'Commit could not be confirmed. Read back the target keys before retrying.');
    }
    const code = (error as { code?: string } | null)?.code;
    const detail = code && /^[A-Z0-9]{5}$/.test(code) ? ` (SQLSTATE ${code})` : '';
    return reject('WRITE_FAILED', `The PostgreSQL operation failed${detail}. No commit was requested.`);
  } finally {
    // Closing a connection with an open transaction rolls it back.
    await client.end().catch(() => undefined);
  }
}
