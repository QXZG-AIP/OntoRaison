/**
 * aol-db command dispatch. `runCli` returns an exit code and never calls
 * `process.exit`, so tests drive it in-process. The read-only guard runs
 * before a client exists: a rejected write makes no HTTP call.
 */

import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { checkReadonlySql, type MongoDocumentQuery } from '@ontology/shared';
import { AolDbError, createClient, redactSecrets, type AolDbClient } from './client.js';
import { loadRepoEnv, MAX_PAGE_SIZE, resolveConfig } from './config.js';
import { mutatePostgres, parseMutationPlan } from './mutate.js';
import { runCsvImport } from './importCommand.js';
import {
  formatColumnLines,
  formatConnectionLines,
  formatObjectLines,
  formatRowsAsTable,
  formatTestResult,
} from './format.js';
import type {
  DatasourceCreateInput,
  DatasourceSummary,
  QueryResultSet,
  ToolConfig,
} from './types.js';

export const VERSION = '0.1.0';

export type CliIo = {
  stdout(text: string): void;
  stderr(text: string): void;
};

export type CliDeps = {
  io?: CliIo;
  client?: AolDbClient;
  config?: ToolConfig;
  stdin?: () => Promise<string>;
};

const USAGE = `aol-db — inspect and query registered datasources, or apply a PostgreSQL data change

Usage:
  aol-db api-base
  aol-db connections [--json]
  aol-db tables --connection <name> [--schema <ns>] [--json]
  aol-db views --connection <name> [--schema <ns>] [--json]
  aol-db schema <[namespace.]table> --connection <name> [--schema <ns>] [--json]
  aol-db query <sql> --connection <name> [--limit <n>] [--timeout <seconds>] [--schema <ns>] [--format table|json]
  aol-db import <file.csv>
  aol-db query --language mongodb --document <json> --connection <name> [--limit <n>] [--timeout <seconds>] [--schema <ns>] [--format table|json]
  aol-db mutate <plan.json|-> --connection <name> [--timeout <seconds>] [--apply --expect-preview <token>]
  aol-db test --connection <name>
  aol-db config set <name> --dbtype <type> --host <h> --port <p> --database <d> --user <u> (--password <p> | --password-stdin) [--description <text>]
  aol-db config set <name> --dbtype sqlite --database <file> [--description <text>]
  aol-db config set <name> --dbtype mongodb --uri <uri> --password <p> [--description <text>]
  aol-db config list [--json]
  aol-db config show <name> [--json]
  aol-db config delete <name>

Global:
  --api-base-url <url>   platform API base (default http://127.0.0.1:3088/api)
  --json                 print raw JSON instead of text
  --help, -h             show this help
  --version              print aol-db v${VERSION}
`;

const OPTIONS = {
  connection: { type: 'string' },
  schema: { type: 'string' },
  limit: { type: 'string' },
  timeout: { type: 'string' },
  apply: { type: 'boolean' },
  'expect-preview': { type: 'string' },
  format: { type: 'string' },
  language: { type: 'string' },
  document: { type: 'string' },
  dbtype: { type: 'string' },
  host: { type: 'string' },
  port: { type: 'string' },
  database: { type: 'string' },
  user: { type: 'string' },
  password: { type: 'string' },
  'password-stdin': { type: 'boolean' },
  uri: { type: 'string' },
  description: { type: 'string' },
  'api-base-url': { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean' },
} as const;

type FlagValues = {
  connection?: string;
  schema?: string;
  limit?: string;
  timeout?: string;
  apply?: boolean;
  'expect-preview'?: string;
  format?: string;
  language?: string;
  document?: string;
  dbtype?: string;
  host?: string;
  port?: string;
  database?: string;
  user?: string;
  password?: string;
  'password-stdin'?: boolean;
  uri?: string;
  description?: string;
  'api-base-url'?: string;
  json?: boolean;
  help?: boolean;
  version?: boolean;
};

type Ctx = {
  io: CliIo;
  values: FlagValues;
  positionals: string[];
  deps: CliDeps;
};

class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

const defaultIo: CliIo = {
  stdout: (text) => process.stdout.write(text.endsWith('\n') ? text : `${text}\n`),
  stderr: (text) => process.stderr.write(text.endsWith('\n') ? text : `${text}\n`),
};

async function readProcessStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseFlags(argv: string[]): { values: FlagValues; positionals: string[] } {
  try {
    const parsed = parseArgs({
      args: argv,
      options: OPTIONS,
      allowPositionals: true,
      strict: true,
    });
    return { values: parsed.values as FlagValues, positionals: parsed.positionals };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new UsageError(message);
  }
}

function stringFlag(value: string | boolean | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function noExtra(positionals: string[], count: number, message: string): void {
  if (positionals.length !== count) {
    throw new UsageError(message);
  }
}

function requireConnection(ctx: Ctx): string {
  const name = stringFlag(ctx.values.connection);
  if (name === undefined) {
    throw new UsageError('--connection is required');
  }
  return name;
}

function assertPositiveFlag(flag: string, value: string | undefined): void {
  if (value === undefined) {
    return;
  }
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new UsageError(`${flag} must be a positive integer`);
  }
}

function emitLine(io: CliIo, line: string): void {
  io.stdout(redactSecrets(line));
}

function emitJson(io: CliIo, value: unknown): void {
  // Query JSON is user data; the password regex would also eat the quotes
  // around a masked credential, so structured output is masked before
  // stringify instead of being run through redactSecrets.
  io.stdout(JSON.stringify(value, null, 2));
}

function emitError(io: CliIo, code: string, message: string): void {
  io.stderr(redactSecrets(`error: ${code} ${message}`));
}

function writeQueryResult(ctx: Ctx, result: QueryResultSet, format: string): void {
  if (format === 'table') {
    // Query rows are user data: `redactSecrets` would rewrite cell values such
    // as "password=hunter2". Structured output escapes the same regexes for the
    // same reason, so the masking stays limited to connection metadata.
    ctx.io.stdout(formatRowsAsTable(result.columns, result.rows));
  } else {
    emitJson(ctx.io, result.rows);
  }
  if (result.truncated) {
    ctx.io.stderr(redactSecrets('warning: RESULT_TRUNCATED'));
  }
}

function runtime(ctx: Ctx): { config: ToolConfig; client: AolDbClient } {
  const flagged = stringFlag(ctx.values['api-base-url']);
  let config: ToolConfig;
  if (ctx.deps.config) {
    config = flagged
      ? { ...ctx.deps.config, baseUrl: flagged.replace(/\/+$/, '') }
      : ctx.deps.config;
  } else {
    loadRepoEnv();
    config = resolveConfig({ apiBaseUrl: flagged, env: process.env });
  }
  return { config, client: ctx.deps.client ?? createClient(config) };
}

function masked(item: DatasourceSummary): DatasourceSummary {
  const connection = { ...item.connection };
  if (connection.password !== undefined) {
    connection.password = '******';
  }
  if (connection.uri !== undefined) {
    connection.uri = redactSecrets(connection.uri);
  }
  return { ...item, connection };
}

async function connectionsCommand(ctx: Ctx): Promise<number> {
  noExtra(ctx.positionals, 1, 'connections takes no positional arguments');
  const { client } = runtime(ctx);
  const items = await client.listConnections();
  if (ctx.values.json === true) {
    emitJson(ctx.io, items);
  } else {
    for (const item of items) {
      emitLine(ctx.io, item.name);
    }
  }
  return 0;
}

async function objectsCommand(ctx: Ctx, kind: 'tables' | 'views'): Promise<number> {
  noExtra(ctx.positionals, 1, `${kind} takes no positional arguments`);
  const name = requireConnection(ctx);
  const schema = stringFlag(ctx.values.schema);
  const { client } = runtime(ctx);
  const found = await client.resolveConnection(name);
  const items =
    kind === 'tables'
      ? await client.listTables(found.id, schema)
      : await client.listViews(found.id, schema);
  if (ctx.values.json === true) {
    emitJson(ctx.io, items);
  } else {
    for (const line of formatObjectLines(items)) {
      emitLine(ctx.io, line);
    }
  }
  return 0;
}

async function schemaCommand(ctx: Ctx): Promise<number> {
  if (ctx.positionals.length !== 2) {
    throw new UsageError('schema needs <[namespace.]table>');
  }
  const name = requireConnection(ctx);
  const arg = ctx.positionals[1].trim();
  if (arg === '') {
    throw new UsageError('schema needs <[namespace.]table>');
  }
  const flagSchema = stringFlag(ctx.values.schema);
  const dot = arg.indexOf('.');
  let table = arg;
  let schema = flagSchema;
  if (dot > 0 && dot < arg.length - 1) {
    table = arg.slice(dot + 1);
    schema = flagSchema ?? arg.slice(0, dot);
  }
  const { client } = runtime(ctx);
  const found = await client.resolveConnection(name);
  const columns = await client.describeTable(found.id, table, schema);
  if (ctx.values.json === true) {
    emitJson(ctx.io, columns);
  } else {
    for (const line of formatColumnLines(columns)) {
      emitLine(ctx.io, line);
    }
  }
  return 0;
}

async function queryCommand(ctx: Ctx): Promise<number> {
  const language = stringFlag(ctx.values.language) ?? 'sql';
  if (language !== 'sql' && language !== 'mongodb') {
    throw new UsageError('--language must be sql or mongodb');
  }
  const format = stringFlag(ctx.values.format) ?? 'json';
  if (format !== 'json' && format !== 'table') {
    throw new UsageError('--format must be table or json');
  }
  const connectionName = requireConnection(ctx);
  assertPositiveFlag('--limit', ctx.values.limit);
  assertPositiveFlag('--timeout', ctx.values.timeout);
  const { config, client } = runtime(ctx);
  const requestedLimit = ctx.values.limit === undefined ? config.pageSize : Number(ctx.values.limit);
  if (requestedLimit > MAX_PAGE_SIZE) {
    ctx.io.stderr(redactSecrets(`warning: LIMIT_CLAMPED ${MAX_PAGE_SIZE}`));
  }
  const limit = Math.min(requestedLimit, MAX_PAGE_SIZE);
  const timeoutSeconds =
    ctx.values.timeout === undefined
      ? Math.round(config.timeoutMs / 1000)
      : Number(ctx.values.timeout);
  const schema = stringFlag(ctx.values.schema);
  const opts = { limit, timeoutSeconds, ...(schema ? { schema } : {}) };

  if (language === 'mongodb') {
    if (ctx.positionals.length > 1) {
      throw new UsageError('mongodb query takes --document, not a SQL positional');
    }
    const rawDocument = stringFlag(ctx.values.document);
    if (rawDocument === undefined || rawDocument.trim() === '') {
      throw new UsageError('--document <json> is required with --language mongodb');
    }
    let document: unknown;
    try {
      document = JSON.parse(rawDocument);
    } catch {
      throw new UsageError('--document must be valid JSON');
    }
    if (typeof document !== 'object' || document === null || Array.isArray(document)) {
      throw new UsageError('--document must be a JSON object');
    }
    const found = await client.resolveConnection(connectionName);
    const result = await client.queryDocument(
      found.id,
      document as MongoDocumentQuery,
      opts,
    );
    writeQueryResult(ctx, result, format);
    return 0;
  }

  if (ctx.values.document !== undefined) {
    throw new UsageError('--document requires --language mongodb');
  }
  const sql = ctx.positionals.slice(1).join(' ').trim();
  if (sql === '') {
    throw new UsageError('query needs a SQL statement');
  }
  const verdict = checkReadonlySql(sql);
  if (!verdict.ok) {
    emitError(ctx.io, 'READ_ONLY_VIOLATION', verdict.reason);
    return 1;
  }
  const found = await client.resolveConnection(connectionName);
  const result = await client.query(found.id, sql, opts);
  writeQueryResult(ctx, result, format);
  return 0;
}

async function mutateCommand(ctx: Ctx): Promise<number> {
  noExtra(ctx.positionals, 2, 'mutate needs a JSON plan file or - for stdin');
  const name = requireConnection(ctx);
  assertPositiveFlag('--timeout', ctx.values.timeout);
  if (Object.keys(ctx.values).some((flag) => !['connection', 'timeout', 'apply', 'expect-preview', 'api-base-url', 'json'].includes(flag))) {
    throw new UsageError('mutate accepts only --connection, --timeout, --apply, --expect-preview, --api-base-url and --json');
  }
  const preview = ctx.values['expect-preview'];
  if (ctx.values.apply ? !preview || !/^[a-f0-9]{64}$/.test(preview) : preview !== undefined) {
    throw new UsageError('--apply and --expect-preview <token> must be supplied together');
  }
  const endpoint = process.env.AOL_DB_WRITE_URL;
  const file = ctx.positionals[1];
  const text = await (file === '-'
    ? (ctx.deps.stdin ?? readProcessStdin)()
    : readFile(file, 'utf8')
  ).catch(() => { throw new AolDbError('Could not read the write plan.', 'PLAN_UNREADABLE', 1); });
  const plan = parseMutationPlan(text);
  const { config, client } = runtime(ctx);
  const found = await client.resolveConnection(name).catch((error: unknown) => {
    const code = error instanceof AolDbError && /^[A-Z_]+$/.test(error.code) ? error.code : 'DRIVER_ERROR';
    throw new AolDbError('Could not resolve the registered write target.', code, 1);
  });
  const timeoutMs = Math.min(120_000, ctx.values.timeout ? Number(ctx.values.timeout) * 1000 : config.timeoutMs);
  const result = await mutatePostgres(found, plan, { endpoint, timeoutMs, expectedPreview: preview });
  emitJson(ctx.io, result);
  return 0;
}

async function testCommand(ctx: Ctx): Promise<number> {
  noExtra(ctx.positionals, 1, 'test takes no positional arguments');
  const name = requireConnection(ctx);
  const { client } = runtime(ctx);
  const found = await client.resolveConnection(name);
  const result = await client.test(found.id);
  emitLine(ctx.io, formatTestResult(result));
  // A failed probe is a runtime failure (design M10): exit 1 so scripts and
  // agents can branch on the exit code instead of parsing stdout.
  return result.ok ? 0 : 1;
}

async function configList(ctx: Ctx): Promise<number> {
  noExtra(ctx.positionals, 2, 'config list takes no arguments');
  const { client } = runtime(ctx);
  const items = await client.listConnections();
  if (ctx.values.json === true) {
    emitJson(ctx.io, items);
  } else {
    for (const line of formatConnectionLines(items)) {
      emitLine(ctx.io, line);
    }
  }
  return 0;
}

function showLines(item: DatasourceSummary): string[] {
  const view = masked(item);
  const rows: Array<[string, string | undefined]> = [
    ['id', view.id],
    ['name', view.name],
    ['description', view.description],
    ['dbtype', view.dbtype],
    ['status', view.status],
    ['host', view.connection.host],
    ['port', view.connection.port],
    ['database', view.connection.database],
    ['username', view.connection.username],
    ['authSource', view.connection.authSource],
    ['password', view.connection.password],
    ['uri', view.connection.uri],
    ['lastCheckedAt', view.lastCheckedAt],
    ['updatedAt', view.updatedAt],
  ];
  return rows
    .filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== '')
    .map(([key, value]) => `${key}: ${value}`);
}

async function configShow(ctx: Ctx): Promise<number> {
  if (ctx.positionals.length !== 3 || ctx.positionals[2].trim() === '') {
    throw new UsageError('config show needs <name>');
  }
  const { client } = runtime(ctx);
  const found = await client.resolveConnection(ctx.positionals[2].trim());
  if (ctx.values.json === true) {
    emitJson(ctx.io, masked(found));
  } else {
    for (const line of showLines(found)) {
      emitLine(ctx.io, line);
    }
  }
  return 0;
}

async function configDelete(ctx: Ctx): Promise<number> {
  if (ctx.positionals.length !== 3 || ctx.positionals[2].trim() === '') {
    throw new UsageError('config delete needs <name>');
  }
  const { client } = runtime(ctx);
  const found = await client.resolveConnection(ctx.positionals[2].trim());
  await client.deleteDatasource(found.id);
  emitLine(ctx.io, `deleted ${found.name}`);
  return 0;
}

function stripTrailingNewlines(value: string): string {
  return value.replace(/(?:\r?\n)+$/, '');
}

async function readPassword(ctx: Ctx): Promise<string> {
  if (ctx.values['password-stdin'] === true) {
    const read = ctx.deps.stdin ?? readProcessStdin;
    const password = stripTrailingNewlines(await read());
    if (password === '') {
      throw new UsageError('--password-stdin produced an empty password');
    }
    return password;
  }
  const password = typeof ctx.values.password === 'string' ? ctx.values.password : undefined;
  if (password === undefined || password === '') {
    throw new UsageError('config set needs --password or --password-stdin');
  }
  return password;
}

async function configSet(ctx: Ctx): Promise<number> {
  if (ctx.positionals.length !== 3 || ctx.positionals[2].trim() === '') {
    throw new UsageError('config set needs <name>');
  }
  const name = ctx.positionals[2].trim();
  const dbtype = stringFlag(ctx.values.dbtype);
  if (dbtype === undefined) {
    throw new UsageError('--dbtype is required');
  }
  const uri = stringFlag(ctx.values.uri);
  const host = stringFlag(ctx.values.host);
  const port = stringFlag(ctx.values.port);
  const database = stringFlag(ctx.values.database);
  const user = stringFlag(ctx.values.user);
  let connection: DatasourceCreateInput['connection'];
  if (dbtype === 'sqlite') {
    if (!database) {
      throw new UsageError('SQLite config set needs --database <file>');
    }
    if (uri || host || port || user || ctx.values.password !== undefined || ctx.values['password-stdin']) {
      throw new UsageError('SQLite config set accepts a database file path without network credentials');
    }
    connection = { database };
  } else {
    const complete = Boolean(host && port && database && user);
    const partial = Boolean(host || port || database || user);
    if (uri) {
      // The server only accepts a URI for mongodb (isUriMode); forwarding it for
      // any other type fails later with a misleading "Host is required."
      if (dbtype !== 'mongodb') {
        throw new UsageError(
          `--uri only applies to mongodb; use --host --port --database --user for ${dbtype}`,
        );
      }
      if (partial && !complete) {
        throw new UsageError(
          'pass --uri alone, or a complete --host --port --database --user set',
        );
      }
    } else if (!complete) {
      throw new UsageError('config set needs --host --port --database --user, or --uri for mongodb');
    }
    let uriHasCredentials = false;
    if (uri) {
      try {
        uriHasCredentials = new URL(uri).username !== '';
      } catch {
        uriHasCredentials = false;
      }
    }
    const password =
      uriHasCredentials && ctx.values.password === undefined && ctx.values['password-stdin'] !== true
        ? undefined
        : await readPassword(ctx);
    connection = password === undefined ? {} : { password };
    if (uri) {
      connection.uri = uri;
    }
    if (complete) {
      connection.host = host;
      connection.port = port;
      connection.database = database;
      connection.username = user;
    }
  }
  const input: DatasourceCreateInput = { name, dbtype, connection };
  const description = stringFlag(ctx.values.description);
  if (description !== undefined) {
    input.description = description;
  }
  const { client } = runtime(ctx);
  const created = await client.createDatasource(input);
  emitLine(ctx.io, `registered ${created.name} (${created.id})`);
  return 0;
}

async function configCommand(ctx: Ctx): Promise<number> {
  const sub = ctx.positionals[1];
  if (sub === undefined) {
    throw new UsageError('config needs set, list, show, or delete');
  }
  switch (sub) {
    case 'list':
      return configList(ctx);
    case 'show':
      return configShow(ctx);
    case 'delete':
      return configDelete(ctx);
    case 'set':
      return configSet(ctx);
    default:
      throw new UsageError(`unknown config command '${sub}'`);
  }
}

async function importCommand(ctx: Ctx): Promise<number> {
  const filePath = ctx.positionals[1];
  if (!filePath) {
    throw new UsageError('import needs a CSV file path');
  }
  const { client } = runtime(ctx);
  const outcome = await runCsvImport(filePath, client, process.env);
  if (!outcome.ok) {
    emitError(ctx.io, outcome.code, outcome.message);
    return outcome.code === 'USAGE' ? 2 : 1;
  }
  const { datasourceId, datasourceName, ...rest } = outcome;
  ctx.io.stdout(
    JSON.stringify({ datasource: { id: datasourceId, name: datasourceName }, ...rest }, null, 2),
  );
  return 0;
}

async function dispatch(argv: string[], deps: CliDeps, io: CliIo): Promise<number> {
  const { values, positionals } = parseFlags(argv);
  if (values.version === true) {
    io.stdout(`aol-db v${VERSION}`);
    return 0;
  }
  if (values.help === true) {
    io.stdout(USAGE);
    return 0;
  }
  const command = positionals[0];
  if (command === undefined) {
    throw new UsageError('a command is required');
  }
  if (command !== 'mutate' && (values.apply !== undefined || values['expect-preview'] !== undefined)) {
    throw new UsageError('--apply and --expect-preview are only supported by mutate');
  }
  const ctx: Ctx = { io, values, positionals, deps };
  switch (command) {
    case 'api-base':
      io.stdout(runtime(ctx).config.baseUrl);
      return 0;
    case 'connections':
      return connectionsCommand(ctx);
    case 'import':
      return importCommand(ctx);
    case 'tables':
      return objectsCommand(ctx, 'tables');
    case 'views':
      return objectsCommand(ctx, 'views');
    case 'schema':
      return schemaCommand(ctx);
    case 'query':
      return queryCommand(ctx);
    case 'mutate':
      return mutateCommand(ctx);
    case 'test':
      return testCommand(ctx);
    case 'config':
      return configCommand(ctx);
    default:
      throw new UsageError(`unknown command '${command}'`);
  }
}

export async function runCli(argv: string[], deps: CliDeps = {}): Promise<number> {
  const io = deps.io ?? defaultIo;
  try {
    return await dispatch(argv, deps, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(redactSecrets(USAGE));
      emitError(io, 'USAGE', error.message);
      return 2;
    }
    if (error instanceof AolDbError) {
      emitError(io, error.code, error.message);
      return error.exitCode;
    }
    const message = error instanceof Error ? error.message : String(error);
    emitError(io, 'UNEXPECTED', message);
    return 1;
  }
}
