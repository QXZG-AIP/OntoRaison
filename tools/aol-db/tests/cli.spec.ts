import type { MongoDocumentQuery } from '@ontology/shared';
import { describe, expect, it, vi } from 'vitest';
import { AolDbError, type AolDbClient } from '../src/client.js';
import { runCli, type CliIo } from '../src/cli.js';
import * as publicApi from '../src/index.js';
import { formatConnectionLines, formatRowsAsTable } from '../src/format.js';
import type {
  DatasourceCreateInput,
  DatasourceSummary,
  QueryResultSet,
  TestConnectionResult,
  ToolConfig,
} from '../src/types.js';

const config: ToolConfig = {
  baseUrl: 'http://api:3088/api',
  timeoutMs: 30_000,
  pageSize: 2000,
};

function summary(
  name: string,
  extras: Partial<DatasourceSummary> = {},
): DatasourceSummary {
  return {
    id: 'data-source-001',
    name,
    dbtype: 'clickhouse',
    status: 'ok',
    updatedAt: '2026-11-13T00:00:00.000Z',
    connection: {
      host: 'h',
      port: '1',
      database: 'd',
      username: 'u',
      password: '******',
    },
    ...extras,
  };
}

type QueryOpts = { limit: number; timeoutSeconds: number; schema?: string };

type Calls = {
  list: number;
  resolve: string[];
  tables: Array<{ id: string; schema?: string }>;
  views: Array<{ id: string; schema?: string }>;
  describe: Array<{ id: string; table: string; schema?: string }>;
  query: Array<{ id: string; sql: string; opts: QueryOpts }>;
  queryDocument: Array<{ id: string; document: MongoDocumentQuery; opts: QueryOpts }>;
  test: string[];
  create: DatasourceCreateInput[];
  delete: string[];
};

function harness(options?: {
  summaries?: DatasourceSummary[];
  queryResult?: QueryResultSet;
  testResult?: TestConnectionResult;
  failCreate?: Error;
}) {
  const summaries = options?.summaries ?? [summary('x')];
  const calls: Calls = {
    list: 0,
    resolve: [],
    tables: [],
    views: [],
    describe: [],
    query: [],
    queryDocument: [],
    test: [],
    create: [],
    delete: [],
  };
  const client: AolDbClient = {
    async listConnections() {
      calls.list += 1;
      return summaries;
    },
    async resolveConnection(name) {
      calls.resolve.push(name);
      const found = summaries.find((item) => item.name === name.trim());
      if (!found) {
        throw new AolDbError(`Datasource '${name.trim()}' is not registered.`, 'NOT_FOUND', 1);
      }
      return found;
    },
    async listTables(id, schema) {
      calls.tables.push({ id, schema });
      return [{ namespace: 'demo', name: 't' }];
    },
    async listViews(id, schema) {
      calls.views.push({ id, schema });
      return [{ namespace: '', name: 'v' }];
    },
    async describeTable(id, table, schema) {
      calls.describe.push({ id, table, schema });
      return [{ name: 'id', type: 'Int64', primary: true, nullable: false }];
    },
    async query(id, sql, opts) {
      calls.query.push({ id, sql, opts });
      return (
        options?.queryResult ?? {
          columns: [{ name: 'x', type: '' }],
          rows: [{ x: 1 }],
          rowCount: 1,
          truncated: false,
        }
      );
    },
    async queryDocument(id, document, opts) {
      calls.queryDocument.push({ id, document, opts });
      return (
        options?.queryResult ?? {
          columns: [{ name: 'x', type: '' }],
          rows: [{ x: 1 }],
          rowCount: 1,
          truncated: false,
        }
      );
    },
    async test(id) {
      calls.test.push(id);
      return options?.testResult ?? { ok: true, message: 'ok', latencyMs: 12 };
    },
    async createDatasource(input) {
      calls.create.push(input);
      if (options?.failCreate) {
        throw options.failCreate;
      }
      return summary(input.name, { id: 'data-source-009' });
    },
    async deleteDatasource(id) {
      calls.delete.push(id);
    },
  };
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  };
  return { calls, client, io, out, err, summaries };
}

describe('connections', () => {
  it('prints one name per line and the raw list as JSON', async () => {
    const { calls, client, io, out } = harness({
      summaries: [summary('practice'), summary('other', { id: 'data-source-002' })],
    });

    expect(await runCli(['connections'], { io, client, config })).toBe(0);
    expect(out).toEqual(['practice', 'other']);

    out.length = 0;
    expect(await runCli(['connections', '--json'], { io, client, config })).toBe(0);
    expect(JSON.parse(out[0])).toEqual([
      summary('practice'),
      summary('other', { id: 'data-source-002' }),
    ]);
    expect(calls.list).toBe(2);
  });

  it('prints nothing for an empty registry', async () => {
    const { client, io, out } = harness({ summaries: [] });
    expect(await runCli(['connections'], { io, client, config })).toBe(0);
    expect(out).toEqual([]);
  });
});

describe('mutate', () => {
  const args = ['mutate', '-', '--connection', 'x'];
  const plan = {
    schema: 'public',
    table: 'orders',
    operation: 'update',
    rows: [{ key: { id: 1 }, values: { status: 'closed' } }],
  };

  it('rejects apply without a preview token before resolving a datasource', async () => {
    const { calls, client, io, err } = harness();
    expect(await runCli([...args, '--apply'], { io, client, config })).toBe(2);
    expect(err.at(-1)).toMatch(/--apply and --expect-preview/);
    expect(calls.resolve).toEqual([]);
  });

  it('rejects a key change in the plan before resolving a datasource', async () => {
    const { calls, client, io, err } = harness();
    const stdin = async () => JSON.stringify({ ...plan, rows: [{ key: { id: 1 }, values: { id: 2 } }] });
    expect(await runCli(args, { io, client, config, stdin })).toBe(1);
    expect(err[0]).toMatch(/INVALID_PLAN.*primary-key columns/);
    expect(calls.resolve).toEqual([]);
  });

  it('rejects a destination mismatch without disclosing connection details', async () => {
    const { calls, client, io, err } = harness({ summaries: [summary('x', { dbtype: 'postgresql' })] });
    const stdin = async () => JSON.stringify(plan);
    vi.stubEnv('AOL_DB_WRITE_URL', 'postgres://writer:example-secret@wrong-host:1/d');
    try {
      expect(await runCli(args, { io, client, config, stdin })).toBe(1);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(err[0]).toMatch(/WRITE_TARGET_MISMATCH/);
    expect(err[0]).not.toMatch(/example-secret|wrong-host/);
    expect(calls.resolve).toEqual(['x']);
    expect(calls.query).toEqual([]);
  });
});

describe('tables, views, and schema', () => {
  it('resolves the connection and lists tables', async () => {
    const { calls, client, io, out } = harness();

    expect(await runCli(['tables', '--connection', 'x'], { io, client, config })).toBe(0);

    expect(calls.resolve).toEqual(['x']);
    expect(calls.tables).toEqual([{ id: 'data-source-001', schema: undefined }]);
    expect(out).toEqual(['demo.t']);
  });

  it('forwards --schema to tables and views', async () => {
    const { calls, client, io, out } = harness();

    expect(
      await runCli(['tables', '--connection', 'x', '--schema', 's'], { io, client, config }),
    ).toBe(0);
    expect(
      await runCli(['views', '--connection', 'x', '--schema', 's'], { io, client, config }),
    ).toBe(0);

    expect(calls.tables).toEqual([{ id: 'data-source-001', schema: 's' }]);
    expect(calls.views).toEqual([{ id: 'data-source-001', schema: 's' }]);
    expect(out).toEqual(['demo.t', 'v']);
  });

  it('splits a dotted schema argument into namespace and table', async () => {
    const { calls, client, io, out } = harness();

    expect(
      await runCli(['schema', 'public.t', '--connection', 'x'], { io, client, config }),
    ).toBe(0);

    expect(calls.describe).toEqual([
      { id: 'data-source-001', table: 't', schema: 'public' },
    ]);
    expect(out).toEqual(['id: Int64 NOT NULL (PK)']);
  });
});

describe('query', () => {
  it('sends a MongoDB document query when --language mongodb is set', async () => {
    const { calls, client, io, out } = harness();

    expect(
      await runCli(
        [
          'query',
          '--language',
          'mongodb',
          '--document',
          '{"collection":"orders","filter":{"status":"paid"}}',
          '--connection',
          'x',
          '--limit',
          '5',
        ],
        { io, client, config },
      ),
    ).toBe(0);

    expect(calls.queryDocument).toEqual([
      {
        id: 'data-source-001',
        document: { collection: 'orders', filter: { status: 'paid' } },
        opts: { limit: 5, timeoutSeconds: 30 },
      },
    ]);
    expect(JSON.parse(out[0])).toEqual([{ x: 1 }]);
  });

  it('rejects invalid MongoDB document JSON before any request', async () => {
    const { calls, client, io, err } = harness();

    const code = await runCli(
      ['query', '--language', 'mongodb', '--document', '{bad', '--connection', 'x'],
      { io, client, config },
    );

    expect(code).toBe(2);
    expect(err.some((line) => line.includes('--document must be valid JSON'))).toBe(true);
    expect(calls.queryDocument).toEqual([]);
  });

  it('rejects a SQL positional with --language mongodb and document without the flag', async () => {
    const { calls, client, io, err } = harness();

    const positional = await runCli(
      [
        'query',
        'SELECT 1',
        '--language',
        'mongodb',
        '--document',
        '{"collection":"orders"}',
        '--connection',
        'x',
      ],
      { io, client, config },
    );
    expect(positional).toBe(2);
    expect(err.some((line) => line.includes('--document, not a SQL positional'))).toBe(true);

    const document = await runCli(
      ['query', 'SELECT 1', '--document', '{}', '--connection', 'x'],
      { io, client, config },
    );
    expect(document).toBe(2);
    expect(err.some((line) => line.includes('--document requires --language mongodb'))).toBe(true);
    expect(calls.queryDocument).toEqual([]);
  });

  it('reports the server MongoDB query rejection with a non-zero exit', async () => {
    const { client, io, err } = harness();
    client.query = async () => {
      throw new AolDbError(
        'MongoDB query is not supported yet.',
        'DATASOURCE_DBTYPE_UNSUPPORTED',
        1,
      );
    };

    const code = await runCli(['query', 'SELECT 1', '--connection', 'x'], {
      io,
      client,
      config,
    });

    expect(code).toBe(1);
    expect(err[0]).toContain('error: DATASOURCE_DBTYPE_UNSUPPORTED');
    expect(err[0]).toContain('MongoDB query is not supported yet.');
  });

  it('prints the row array as JSON', async () => {
    const { calls, client, io, out } = harness();

    expect(
      await runCli(['query', 'SELECT 1 AS x', '--connection', 'x'], { io, client, config }),
    ).toBe(0);

    expect(JSON.parse(out[0])).toEqual([{ x: 1 }]);
    expect(calls.query).toEqual([
      {
        id: 'data-source-001',
        sql: 'SELECT 1 AS x',
        opts: { limit: 2000, timeoutSeconds: 30 },
      },
    ]);
  });

  it('renders a table and passes limit, timeout, and schema overrides', async () => {
    const { calls, client, io, out } = harness();

    expect(
      await runCli(
        [
          'query',
          'SELECT 1 AS x',
          '--connection',
          'x',
          '--format',
          'table',
          '--limit',
          '7',
          '--timeout',
          '9',
          '--schema',
          'public',
        ],
        { io, client, config },
      ),
    ).toBe(0);

    expect(out).toEqual([formatRowsAsTable([{ name: 'x' }], [{ x: 1 }])]);
    expect(calls.query[0].opts).toEqual({
      limit: 7,
      timeoutSeconds: 9,
      schema: 'public',
    });
  });

  it('warns on a truncated result and still exits 0', async () => {
    const { client, io, out, err } = harness({
      queryResult: {
        columns: [{ name: 'x', type: '' }],
        rows: [{ x: 1 }, { x: 2 }],
        rowCount: 2,
        truncated: true,
      },
    });

    expect(
      await runCli(['query', 'SELECT 1 AS x', '--connection', 'x'], { io, client, config }),
    ).toBe(0);
    expect(JSON.parse(out[0])).toEqual([{ x: 1 }, { x: 2 }]);
    expect(err).toEqual(['warning: RESULT_TRUNCATED']);
  });

  it('does not redact query rows in table output', async () => {
    const { client, io, out } = harness({
      queryResult: {
        columns: [{ name: 'v', type: '' }],
        rows: [{ v: 'password=hunter2' }],
        rowCount: 1,
        truncated: false,
      },
    });

    expect(
      await runCli(
        ['query', 'SELECT 1 AS v', '--connection', 'x', '--format', 'table'],
        { io, client, config },
      ),
    ).toBe(0);
    expect(out.join('')).toContain('password=hunter2');
  });

  it('warns when --limit exceeds the maximum page size', async () => {
    const { calls, client, io, err } = harness();

    expect(
      await runCli(['query', 'SELECT 1', '--connection', 'x', '--limit', '10000'], {
        io,
        client,
        config,
      }),
    ).toBe(0);
    expect(calls.query[0].opts.limit).toBe(5000);
    expect(err).toEqual(['warning: LIMIT_CLAMPED 5000']);
  });

  it('rejects a write before any client call', async () => {
    const { calls, client, io, err } = harness();

    const code = await runCli(['query', 'DELETE FROM t', '--connection', 'x'], {
      io,
      client,
      config,
    });

    expect(code).toBe(1);
    expect(err[0].startsWith('error: READ_ONLY_VIOLATION')).toBe(true);
    expect(calls.resolve).toEqual([]);
    expect(calls.query).toEqual([]);
  });

  it('rejects a second statement and allows a write keyword inside a string', async () => {
    const { calls, client, io, err } = harness();

    expect(
      await runCli(['query', 'SELECT 1; DROP TABLE t', '--connection', 'x'], {
        io,
        client,
        config,
      }),
    ).toBe(1);
    expect(err[0].startsWith('error: READ_ONLY_VIOLATION')).toBe(true);
    expect(calls.query).toEqual([]);

    const sql = "SELECT '-- DROP TABLE t'";
    expect(await runCli(['query', sql, '--connection', 'x'], { io, client, config })).toBe(0);
    expect(calls.query.map((call) => call.sql)).toEqual([sql]);
  });
});

describe('test and config', () => {
  it('prints the connectivity result', async () => {
    const { calls, client, io, out } = harness();
    expect(await runCli(['test', '--connection', 'x'], { io, client, config })).toBe(0);
    expect(calls.test).toEqual(['data-source-001']);
    expect(out).toEqual(['ok (12ms)']);
  });

  it('exits 1 when the probe reports a failure', async () => {
    const { client, io, out } = harness({
      testResult: { ok: false, message: 'connect ECONNREFUSED' },
    });

    expect(await runCli(['test', '--connection', 'x'], { io, client, config })).toBe(1);
    expect(out).toEqual(['failed: connect ECONNREFUSED']);
  });

  it('lists connections with the fixed text layout', async () => {
    const { client, io, out, summaries } = harness();
    expect(await runCli(['config', 'list'], { io, client, config })).toBe(0);
    expect(out).toEqual(formatConnectionLines(summaries));
  });

  it('masks the password in config show', async () => {
    const listed = summary('x', {
      connection: {
        host: 'h',
        port: '1',
        database: 'd',
        username: 'alice',
        password: 'hunter2',
      },
    });
    const { client, io, out } = harness({ summaries: [listed] });

    expect(await runCli(['config', 'show', 'x'], { io, client, config })).toBe(0);

    const text = out.join('\n');
    expect(text).toContain('password: ******');
    expect(text).toContain('username: alice');
    expect(text).not.toContain('hunter2');
  });

  it('requires a password and reads --password-stdin', async () => {
    const missing = harness();
    expect(
      await runCli(
        [
          'config',
          'set',
          'new',
          '--dbtype',
          'mysql',
          '--host',
          'h',
          '--port',
          '3306',
          '--database',
          'd',
          '--user',
          'u',
        ],
        { io: missing.io, client: missing.client, config },
      ),
    ).toBe(2);
    expect(missing.calls.create).toEqual([]);

    const { calls, client, io } = harness();
    expect(
      await runCli(
        [
          'config',
          'set',
          'new',
          '--dbtype',
          'mysql',
          '--host',
          'h',
          '--port',
          '3306',
          '--database',
          'd',
          '--user',
          'u',
          '--password-stdin',
        ],
        { io, client, config, stdin: async () => 's3cret\n' },
      ),
    ).toBe(0);
    expect(calls.create).toEqual([
      {
        name: 'new',
        dbtype: 'mysql',
        connection: {
          host: 'h',
          port: '3306',
          database: 'd',
          username: 'u',
          password: 's3cret',
        },
      },
    ]);
  });

  it('accepts a uri without host fields', async () => {
    const { calls, client, io } = harness();
    expect(
      await runCli(
        [
          'config',
          'set',
          'mongo',
          '--dbtype',
          'mongodb',
          '--uri',
          'mongodb://h/db',
          '--password',
          'pw',
        ],
        { io, client, config },
      ),
    ).toBe(0);
    expect(calls.create).toEqual([
      {
        name: 'mongo',
        dbtype: 'mongodb',
        connection: { uri: 'mongodb://h/db', password: 'pw' },
      },
    ]);
  });

  it('accepts a mongodb uri with credentials without a password flag', async () => {
    const { calls, client, io } = harness();
    expect(
      await runCli(
        [
          'config',
          'set',
          'mongo',
          '--dbtype',
          'mongodb',
          '--uri',
          'mongodb://alice:secret@h/db',
        ],
        { io, client, config },
      ),
    ).toBe(0);
    expect(calls.create).toEqual([
      {
        name: 'mongo',
        dbtype: 'mongodb',
        connection: { uri: 'mongodb://alice:secret@h/db' },
      },
    ]);
  });

  it('rejects --uri for any dbtype other than mongodb', async () => {
    const { calls, client, io, err } = harness();
    const code = await runCli(
      [
        'config',
        'set',
        'pg',
        '--dbtype',
        'postgresql',
        '--uri',
        'postgresql://h/db',
        '--password',
        'pw',
      ],
      { io, client, config },
    );

    expect(code).toBe(2);
    expect(err.some((line) => line.includes('--uri only applies to mongodb'))).toBe(true);
    expect(calls.create).toEqual([]);
  });

  it('reports a server conflict without overwriting', async () => {
    const { calls, client, io, err } = harness({
      failCreate: new AolDbError('Datasource name already exists.', 'CONFLICT', 1),
    });

    const code = await runCli(
      [
        'config',
        'set',
        'x',
        '--dbtype',
        'mysql',
        '--host',
        'h',
        '--port',
        '3306',
        '--database',
        'd',
        '--user',
        'u',
        '--password',
        'pw',
      ],
      { io, client, config },
    );

    expect(code).toBe(1);
    expect(err.join('\n')).toContain('CONFLICT');
    expect(calls.create).toHaveLength(1);
  });

  it('deletes by resolved id', async () => {
    const { calls, client, io } = harness();
    expect(await runCli(['config', 'delete', 'x'], { io, client, config })).toBe(0);
    expect(calls.resolve).toEqual(['x']);
    expect(calls.delete).toEqual(['data-source-001']);
  });
});

describe('usage and failures', () => {
  it('prints the version', async () => {
    const { client, io, out } = harness();
    expect(await runCli(['--version'], { io, client, config })).toBe(0);
    expect(out).toEqual(['aol-db v0.1.0']);
  });

  it('prints help listing every command', async () => {
    const { calls, client, io, out } = harness();
    expect(await runCli(['--help'], { io, client, config })).toBe(0);
    expect(out[0]).toContain('connections');
    expect(out[0]).toContain('tables');
    expect(out[0]).toContain('views');
    expect(out[0]).toContain('schema');
    expect(out[0]).toContain('query');
    expect(out[0]).toContain('test');
    expect(out[0]).toContain('config set');
    expect(out[0]).toContain('config list');
    expect(out[0]).toContain('config show');
    expect(out[0]).toContain('config delete');
    expect(calls.list).toBe(0);
  });

  it('returns 2 for an unknown command, a missing connection, and a bad format', async () => {
    const { calls, client, io, err } = harness();

    expect(await runCli(['nope'], { io, client, config })).toBe(2);
    expect(await runCli(['tables'], { io, client, config })).toBe(2);
    expect(
      await runCli(['query', 'SELECT 1', '--connection', 'x', '--format', 'csv'], {
        io,
        client,
        config,
      }),
    ).toBe(2);

    expect(err.join('\n')).toContain('error: USAGE');
    expect(calls.query).toEqual([]);
    expect(calls.resolve).toEqual([]);
  });

  it('maps an unreachable API and redacts unexpected errors', async () => {
    const unreachable = harness();
    unreachable.client.listConnections = async () => {
      throw new AolDbError(
        'Cannot reach the ontology API at http://api:3088/api.',
        'API_UNREACHABLE',
        1,
      );
    };
    expect(await runCli(['connections'], { io: unreachable.io, client: unreachable.client, config })).toBe(
      1,
    );
    expect(unreachable.err.join('\n')).toContain('API_UNREACHABLE');
    expect(unreachable.err.join('\n')).toContain('http://api:3088/api');

    const boom = harness();
    boom.client.listConnections = async () => {
      throw new Error('password=hunter2');
    };
    expect(await runCli(['connections'], { io: boom.io, client: boom.client, config })).toBe(1);
    expect(boom.err).toEqual(['error: UNEXPECTED password=******']);
  });
});

describe('library entry', () => {
  it('exports the programmatic surface', () => {
    expect(typeof publicApi.createClient).toBe('function');
    expect(typeof publicApi.AolDbError).toBe('function');
    expect(typeof publicApi.runCli).toBe('function');
    expect(typeof publicApi.resolveConfig).toBe('function');
    expect(typeof publicApi.loadRepoEnv).toBe('function');
  });
});
