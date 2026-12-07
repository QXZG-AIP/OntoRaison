import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecryptedConnectionConfig } from './types.js';

const driverMocks = vi.hoisted(() => ({
  mysqlCreateConnection: vi.fn(),
  pgClient: vi.fn(),
  clickhouseCreateClient: vi.fn(),
  mssqlConnect: vi.fn(),
  mongoTest: vi.fn(async () => ({ ok: true, message: 'Connection successful.', latencyMs: 1 })),
  mongoListObjects: vi.fn(async () => []),
  mongoColumns: vi.fn(async () => []),
}));

vi.mock('mysql2/promise', () => ({ createConnection: driverMocks.mysqlCreateConnection }));
vi.mock('pg', () => ({ Client: driverMocks.pgClient }));
vi.mock('@clickhouse/client', () => ({ createClient: driverMocks.clickhouseCreateClient }));
vi.mock('mssql', () => ({
  default: { connect: driverMocks.mssqlConnect, NVarChar: 'nvarchar' },
}));
vi.mock('./mongodb.js', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    mongoTest: driverMocks.mongoTest,
    mongoListObjects: driverMocks.mongoListObjects,
    mongoColumns: driverMocks.mongoColumns,
  };
});

const {
  describeTable,
  executeQuery,
  listDatabaseSchema,
  listTables,
  listTableColumns,
  listViews,
  testDatasourceConnection,
} = await import('./drivers.js');

beforeEach(() => {
  driverMocks.mysqlCreateConnection.mockReset();
  driverMocks.pgClient.mockReset();
  driverMocks.clickhouseCreateClient.mockReset();
  driverMocks.mssqlConnect.mockReset();
  driverMocks.mongoTest.mockReset();
  driverMocks.mongoTest.mockResolvedValue({ ok: true, message: 'Connection successful.', latencyMs: 1 });
  driverMocks.mongoListObjects.mockReset();
  driverMocks.mongoListObjects.mockResolvedValue([]);
  driverMocks.mongoColumns.mockReset();
  driverMocks.mongoColumns.mockResolvedValue([]);
});

function config(type: DecryptedConnectionConfig['type']): DecryptedConnectionConfig {
  return { type, host: '127.0.0.1', port: 1, dbname: 'db', username: 'u', password: 'p' };
}

function expectNoConnection(): void {
  expect(driverMocks.mysqlCreateConnection).not.toHaveBeenCalled();
  expect(driverMocks.pgClient).not.toHaveBeenCalled();
  expect(driverMocks.clickhouseCreateClient).not.toHaveBeenCalled();
  expect(driverMocks.mssqlConnect).not.toHaveBeenCalled();
}

describe('unsupported datasource types', () => {
  for (const type of ['oracle'] as const) {
    it(`rejects ${type} before opening any connection`, async () => {
      const expected = { code: 'DATASOURCE_DBTYPE_UNSUPPORTED', status: 400 };
      await expect(listTables(config(type))).rejects.toMatchObject(expected);
      await expect(listViews(config(type))).rejects.toMatchObject(expected);
      await expect(describeTable(config(type), 'orders')).rejects.toMatchObject(expected);
      await expect(executeQuery(config(type), 'SELECT 1', { limit: 1 })).rejects.toMatchObject(
        expected,
      );
      await expect(listDatabaseSchema(config(type))).rejects.toMatchObject(expected);
      expectNoConnection();
    });
  }

  it('dispatches mongodb connection tests to the mongodb driver', async () => {
    const result = await testDatasourceConnection(config('mongodb'));
    expect(result.ok).toBe(true);
    expect(driverMocks.mongoTest).toHaveBeenCalledTimes(1);
    expect(result.message).not.toContain('not implemented');
  });

  it('lists mongodb collections and views through the mongodb driver', async () => {
    driverMocks.mongoListObjects
      .mockResolvedValueOnce([{ namespace: 'app', name: 'orders' }])
      .mockResolvedValueOnce([{ namespace: 'app', name: 'order_view' }]);

    await expect(listTables(config('mongodb'))).resolves.toEqual([
      { namespace: 'app', name: 'orders' },
    ]);
    await expect(listViews(config('mongodb'))).resolves.toEqual([
      { namespace: 'app', name: 'order_view' },
    ]);
    expect(driverMocks.mongoListObjects).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      'collection',
      expect.anything(),
    );
    expect(driverMocks.mongoListObjects).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      'view',
      expect.anything(),
    );
  });

  it('describes mongodb columns without SQL name parsing', async () => {
    driverMocks.mongoColumns.mockResolvedValueOnce([
      { name: '_id', type: 'string', primary: true, nullable: false },
    ]);

    await expect(describeTable(config('mongodb'), 'events.2026')).resolves.toEqual([
      { name: '_id', type: 'string', primary: true, nullable: false },
    ]);
    expect(driverMocks.mongoColumns).toHaveBeenCalledWith(
      expect.anything(),
      'events.2026',
      expect.anything(),
    );

    driverMocks.mongoColumns.mockResolvedValueOnce([
      { name: '_id', type: 'string', primary: true, nullable: false },
    ]);
    await expect(listTableColumns(config('mongodb'), 'events.2026')).resolves.toEqual([
      { name: '_id', type: 'string' },
    ]);
  });

  it('returns lazy MongoDB schema without sampling columns', async () => {
    driverMocks.mongoListObjects.mockResolvedValueOnce([
      { namespace: 'app', name: 'orders' },
    ]);

    await expect(listDatabaseSchema(config('mongodb'))).resolves.toEqual([
      { name: 'orders', columns: [] },
    ]);
    expect(driverMocks.mongoListObjects).toHaveBeenCalledWith(
      expect.anything(),
      'collection',
      expect.anything(),
    );
    expect(driverMocks.mongoColumns).not.toHaveBeenCalled();
  });
});

function mockPgClient(connect: () => Promise<void> = async () => undefined): void {
  driverMocks.pgClient.mockReset();
  driverMocks.pgClient.mockImplementation((config: unknown) => ({
    config,
    connect: vi.fn(connect),
    query: vi.fn(async () => ({ rows: [] })),
    end: vi.fn(async () => undefined),
  }));
}

describe('postgresql transport', () => {
  it('connects with SSL so a hostssl pg_hba rule can accept the client', async () => {
    mockPgClient();

    const result = await testDatasourceConnection(config('postgresql'));

    expect(result.ok).toBe(true);
    expect(driverMocks.pgClient).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '127.0.0.1',
        database: 'db',
        ssl: { rejectUnauthorized: false },
      }),
    );
    expect(await listTables(config('postgresql'))).toEqual([]);
    expect(await listDatabaseSchema(config('postgresql'))).toEqual([]);
    expect(driverMocks.pgClient).toHaveBeenCalledTimes(3);
    for (const [callConfig] of driverMocks.pgClient.mock.calls) {
      expect(callConfig).toMatchObject({ ssl: { rejectUnauthorized: false } });
    }
  });

  it.each([
    'The server does not support SSL connections',
    'no pg_hba.conf entry for host "10.0.0.1", user "u", database "db", SSL encryption',
  ])('falls back to plaintext when SSL is refused (%s)', async (message) => {
    const seen: unknown[] = [];
    driverMocks.pgClient.mockReset();
    driverMocks.pgClient.mockImplementation((config: unknown) => {
      seen.push(config);
      const refused = seen.length === 1;
      return {
        connect: vi.fn(async () => {
          if (refused) {
            throw new Error(message);
          }
        }),
        query: vi.fn(async () => ({ rows: [] })),
        end: vi.fn(async () => undefined),
      };
    });

    const result = await testDatasourceConnection(config('postgresql'));

    expect(result.ok).toBe(true);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ ssl: { rejectUnauthorized: false } });
    expect(seen[1]).not.toHaveProperty('ssl');
  });

  it('does not open a second connection when authentication fails', async () => {
    mockPgClient(async () => {
      throw new Error('password authentication failed for user "u"');
    });

    const result = await testDatasourceConnection(config('postgresql'));

    expect(result.ok).toBe(false);
    expect(result.message).toContain('password authentication failed');
    expect(driverMocks.pgClient).toHaveBeenCalledTimes(1);
  });
});

describe('input validation', () => {
  it('rejects a blank table name before connecting', async () => {
    for (const table of ['', '   ']) {
      await expect(describeTable(config('mysql'), table)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        status: 400,
      });
    }
    expectNoConnection();
  });

  it('rejects a non-positive row limit before connecting', async () => {
    for (const limit of [0, -1]) {
      await expect(executeQuery(config('mysql'), 'SELECT 1', { limit })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        status: 400,
      });
    }
    expectNoConnection();
  });
});
