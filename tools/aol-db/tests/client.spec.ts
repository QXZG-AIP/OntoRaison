import { describe, expect, it } from 'vitest';
import { AolDbError, createClient, httpTimeoutMs, redactSecrets, type FetchLike } from '../src/client.js';
import type { DatasourceSummary, ToolConfig } from '../src/types.js';

const config: ToolConfig = {
  baseUrl: 'http://api:3088/api',
  timeoutMs: 5000,
  pageSize: 2000,
};

type Call = { url: string; init: RequestInit | undefined };

function recorder(
  responses: Array<{ status?: number; body?: unknown; raw?: string }>,
): { fetchImpl: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  let index = 0;
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const response = responses[Math.min(index, responses.length - 1)];
    index += 1;
    const status = response.status ?? 200;
    const text =
      response.raw ??
      (response.body === undefined ? '{}' : JSON.stringify(response.body));
    return new Response(text, { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetchImpl, calls };
}

function summary(name: string, id: string): DatasourceSummary {
  return {
    id,
    name,
    dbtype: 'clickhouse',
    updatedAt: '2026-11-13T00:00:00.000Z',
    connection: { host: 'h', port: '1', database: 'd' },
  };
}

describe('client requests', () => {
  it('GET /datasources returns the unpacked list', async () => {
    const { fetchImpl, calls } = recorder([
      { body: { datasources: [summary('practice', 'data-source-001')] } },
    ]);
    const client = createClient(config, fetchImpl);

    const result = await client.listConnections();

    expect(result).toHaveLength(1);
    expect(calls[0].url).toBe('http://api:3088/api/datasources');
    expect(calls[0].init?.method).toBe('GET');
    expect(
      (calls[0].init?.headers as Record<string, string> | undefined)?.['content-type'],
    ).toBeUndefined();
  });

  it('GET tables/views forwards an encoded schema', async () => {
    const { fetchImpl, calls } = recorder([
      { body: { tables: [{ namespace: 'demo', name: 't' }] } },
      { body: { views: [{ namespace: 'demo', name: 'v' }] } },
    ]);
    const client = createClient(config, fetchImpl);

    const tables = await client.listTables('data-source-001', 'en vi');
    const views = await client.listViews('data-source-001', 'en vi');

    expect(tables).toEqual([{ namespace: 'demo', name: 't' }]);
    expect(views).toEqual([{ namespace: 'demo', name: 'v' }]);
    expect(calls[0].url).toBe(
      'http://api:3088/api/datasources/data-source-001/tables?schema=en%20vi',
    );
    expect(calls[1].url).toBe(
      'http://api:3088/api/datasources/data-source-001/views?schema=en%20vi',
    );
  });

  it('omits the schema query parameter when not given', async () => {
    const { fetchImpl, calls } = recorder([{ body: { tables: [] } }]);
    const client = createClient(config, fetchImpl);

    await client.listTables('ds');

    expect(calls[0].url).toBe('http://api:3088/api/datasources/ds/tables');
  });

  it('encodes the columns table and schema', async () => {
    const { fetchImpl, calls } = recorder([
      {
        body: {
          table: { namespace: '公共', name: '订单' },
          columns: [{ name: 'id', type: 'String', primary: false, nullable: false }],
        },
      },
    ]);
    const client = createClient(config, fetchImpl);

    const columns = await client.describeTable('ds', '公共.订单', 'a b');

    expect(columns).toEqual([
      { name: 'id', type: 'String', primary: false, nullable: false },
    ]);
    expect(calls[0].url).toBe(
      `http://api:3088/api/datasources/ds/columns?table=${encodeURIComponent('公共.订单')}&schema=${encodeURIComponent('a b')}`,
    );
  });

  it('POST query sends the exact body and unpacks the result', async () => {
    const { fetchImpl, calls } = recorder([
      {
        body: {
          columns: [{ name: 'x', type: '' }],
          rows: [{ x: 1 }],
          rowCount: 1,
          truncated: false,
        },
      },
    ]);
    const client = createClient(config, fetchImpl);

    const result = await client.query('ds', 'SELECT 1 AS x', {
      limit: 10,
      timeoutSeconds: 5,
      schema: 'public',
    });

    expect(result.rowCount).toBe(1);
    expect(calls[0].url).toBe('http://api:3088/api/datasources/ds/query');
    expect(calls[0].init?.method).toBe('POST');
    expect(
      (calls[0].init?.headers as Record<string, string>)['content-type'],
    ).toBe('application/json');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      sql: 'SELECT 1 AS x',
      limit: 10,
      timeoutSeconds: 5,
      schema: 'public',
    });
  });

  it('POST query omits an undefined schema from the body', async () => {
    const { fetchImpl, calls } = recorder([
      { body: { columns: [], rows: [], rowCount: 0, truncated: false } },
    ]);
    const client = createClient(config, fetchImpl);

    await client.query('ds', 'SELECT 1', { limit: 10, timeoutSeconds: 5 });

    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      sql: 'SELECT 1',
      limit: 10,
      timeoutSeconds: 5,
    });
  });

  it('POST queryDocument sends language mongodb and the document payload', async () => {
    const { fetchImpl, calls } = recorder([
      {
        body: {
          columns: [{ name: '_id', type: 'string' }],
          rows: [{ _id: 'a' }],
          rowCount: 1,
          truncated: false,
        },
      },
    ]);
    const client = createClient(config, fetchImpl);

    const result = await client.queryDocument(
      'ds',
      { collection: 'orders', filter: { status: 'paid' } },
      { limit: 10, timeoutSeconds: 5, schema: 'app' },
    );

    expect(result.rowCount).toBe(1);
    expect(calls[0].url).toBe('http://api:3088/api/datasources/ds/query');
    expect(calls[0].init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      language: 'mongodb',
      document: { collection: 'orders', filter: { status: 'paid' } },
      limit: 10,
      timeoutSeconds: 5,
      schema: 'app',
    });
  });

  it('test(id) sends exactly the stored-datasource body', async () => {
    const { fetchImpl, calls } = recorder([
      { body: { ok: true, message: 'ok', latencyMs: 3 } },
    ]);
    const client = createClient(config, fetchImpl);

    const result = await client.test('data-source-001');

    expect(result.ok).toBe(true);
    expect(calls[0].url).toBe('http://api:3088/api/datasources/test');
    expect(calls[0].init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      id: 'data-source-001',
      connection: {},
    });
  });

  it('create and delete use the documented endpoints', async () => {
    const { fetchImpl, calls } = recorder([
      { status: 201, body: { datasource: summary('new', 'data-source-002') } },
      { status: 200, body: { ok: true } },
    ]);
    const client = createClient(config, fetchImpl);

    const created = await client.createDatasource({
      name: 'new',
      dbtype: 'mysql',
      connection: { host: 'h', port: '3306', database: 'd', username: 'u', password: 'p' },
    });
    await client.deleteDatasource(created.id);

    expect(created.id).toBe('data-source-002');
    expect(calls[0].url).toBe('http://api:3088/api/datasources');
    expect(calls[0].init?.method).toBe('POST');
    expect(calls[1].url).toBe('http://api:3088/api/datasources/data-source-002');
    expect(calls[1].init?.method).toBe('DELETE');
  });
});

describe('resolveConnection', () => {
  it('matches a single trimmed name', async () => {
    const { fetchImpl } = recorder([
      { body: { datasources: [summary('practice', 'data-source-001')] } },
    ]);
    const client = createClient(config, fetchImpl);

    await expect(client.resolveConnection(' practice ')).resolves.toMatchObject({
      id: 'data-source-001',
    });
  });

  it('fails when nothing matches', async () => {
    const { fetchImpl } = recorder([{ body: { datasources: [] } }]);
    const client = createClient(config, fetchImpl);

    await expect(client.resolveConnection('nope')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      exitCode: 1,
    });
  });

  it('reports both ids when the name is ambiguous', async () => {
    const { fetchImpl } = recorder([
      {
        body: {
          datasources: [
            summary('dup', 'data-source-001'),
            summary('dup', 'data-source-002'),
          ],
        },
      },
    ]);
    const client = createClient(config, fetchImpl);

    const error = await client.resolveConnection('dup').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AolDbError);
    expect(error).toMatchObject({ code: 'CONNECTION_AMBIGUOUS' });
    expect((error as AolDbError).message).toContain('data-source-001');
    expect((error as AolDbError).message).toContain('data-source-002');
  });
});

describe('error mapping', () => {
  it('surfaces the server error code and message', async () => {
    const { fetchImpl } = recorder([
      { status: 400, body: { error: 'DELETE is not allowed', code: 'READ_ONLY_VIOLATION' } },
    ]);
    const client = createClient(config, fetchImpl);

    await expect(client.query('ds', 'DELETE FROM t', { limit: 10, timeoutSeconds: 5 }))
      .rejects.toMatchObject({
        message: 'DELETE is not allowed',
        code: 'READ_ONLY_VIOLATION',
        exitCode: 1,
      });
  });

  it('falls back to DRIVER_ERROR for a non-JSON body', async () => {
    const { fetchImpl } = recorder([{ status: 502, raw: '<html>bad gateway</html>' }]);
    const client = createClient(config, fetchImpl);

    await expect(client.listConnections()).rejects.toMatchObject({
      code: 'DRIVER_ERROR',
      message: 'HTTP 502',
    });
  });

  it('maps transport failures to API_UNREACHABLE with the base url', async () => {
    const fetchImpl: FetchLike = async () => {
      throw new TypeError('fetch failed');
    };
    const client = createClient(config, fetchImpl);

    await expect(client.listConnections()).rejects.toMatchObject({
      code: 'API_UNREACHABLE',
      exitCode: 1,
    });
    await client.listConnections().catch((error: AolDbError) => {
      expect(error.message).toContain('http://api:3088/api');
    });
  });

  it('reports an aborted request as API_TIMEOUT instead of API_UNREACHABLE', async () => {
    const fetchImpl: FetchLike = async () => {
      const error = new Error('This operation was aborted');
      error.name = 'TimeoutError';
      throw error;
    };
    const client = createClient(config, fetchImpl);

    await expect(client.listConnections()).rejects.toMatchObject({
      code: 'API_TIMEOUT',
      exitCode: 1,
    });
  });

  it('lets the HTTP timeout outlast a --timeout above the configured budget', async () => {
    expect(httpTimeoutMs(5000, 60_000)).toBe(65_000);
    expect(httpTimeoutMs(5000, 2000)).toBe(7000);
    expect(httpTimeoutMs(5000, undefined)).toBe(5000);
  });

  it('redacts credentials that a driver slipped into the message', async () => {
    const { fetchImpl } = recorder([
      {
        status: 502,
        body: {
          error: 'connect failed: password=hunter2 host=h',
          code: 'DRIVER_ERROR',
        },
      },
    ]);
    const client = createClient(config, fetchImpl);

    const error = await client.listConnections().catch((caught: unknown) => caught);

    expect((error as AolDbError).message).not.toContain('hunter2');
    expect((error as AolDbError).message).toContain('password=******');
  });
});

describe('redactSecrets', () => {
  it('masks password assignments and URL userinfo', () => {
    expect(redactSecrets('password=hunter2')).toBe('password=******');
    expect(redactSecrets('postgres://user:secret@host/db')).toBe(
      'postgres://user:******@host/db',
    );
    expect(redactSecrets('nothing to hide')).toBe('nothing to hide');
  });
});
