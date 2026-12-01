import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropMongoDatabase, mongoSuiteUri } from '../../storage/mongoSuite.testutil.js';
import { getStore, initStorage } from '../../storage/index.js';
import { resetDatasourceKeyCache } from './crypto.js';
import {
  clampQueryLimit,
  clampQueryTimeoutSeconds,
  createDatasource,
  executeDatasourceQuery,
  listDatasourceTables,
  loadDatasourceConfigByIdStrict,
  QUERY_DEFAULT_LIMIT,
  QUERY_DEFAULT_TIMEOUT_SECONDS,
  QUERY_MAX_LIMIT,
  QUERY_MAX_TIMEOUT_SECONDS,
} from './service.js';
import type { DatasourceType } from './types.js';

const PASSWORD = 'hunter2secret';

function input(name: string, dbtype: DatasourceType = 'clickhouse'): Parameters<typeof createDatasource>[0] {
  return {
    name,
    dbtype,
    connection: {
      host: '127.0.0.1',
      port: '1',
      database: 'probe',
      username: 'u',
      password: PASSWORD,
    },
  };
}

describe('clampQueryLimit', () => {
  it('falls back to the default for missing, zero, negative and non-numeric values', () => {
    for (const value of [undefined, null, 0, -5, 'abc', Number.NaN]) {
      expect(clampQueryLimit(value)).toBe(QUERY_DEFAULT_LIMIT);
    }
  });

  it('clamps to the hard maximum and floors fractions', () => {
    expect(clampQueryLimit(7000)).toBe(QUERY_MAX_LIMIT);
    expect(clampQueryLimit(10.7)).toBe(10);
    expect(clampQueryLimit('42')).toBe(42);
  });
});

describe('clampQueryTimeoutSeconds', () => {
  it('falls back to the default and clamps to the hard maximum', () => {
    expect(clampQueryTimeoutSeconds(undefined)).toBe(QUERY_DEFAULT_TIMEOUT_SECONDS);
    expect(clampQueryTimeoutSeconds(0)).toBe(QUERY_DEFAULT_TIMEOUT_SECONDS);
    expect(clampQueryTimeoutSeconds('abc')).toBe(QUERY_DEFAULT_TIMEOUT_SECONDS);
    expect(clampQueryTimeoutSeconds(1000)).toBe(QUERY_MAX_TIMEOUT_SECONDS);
    expect(clampQueryTimeoutSeconds(5)).toBe(5);
  });
});

type Initializer = () => Promise<() => Promise<void>>;

const initSqlite: Initializer = async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'onto-probe-'));
  await initStorage({ driver: 'sqlite', file: path.join(dir, 'probe.db') });
  return () => rm(dir, { recursive: true, force: true });
};

const rawMongoUri = process.env.MONGO_TEST_URI?.trim() ?? '';
const mongoUri = rawMongoUri === '' ? '' : mongoSuiteUri(rawMongoUri, 'datasourceprobe');

const initMongo: Initializer = async () => {
  await dropMongoDatabase(mongoUri);
  const store = await initStorage({ driver: 'mongo', uri: mongoUri });
  return () => store.close();
};

function describeDatasourceProbe(name: string, init: Initializer): void {
  describe(`datasource probe on ${name}`, () => {
    let cleanup: () => Promise<void>;

    beforeEach(async () => {
      cleanup = await init();
    });

    afterEach(async () => {
      await cleanup();
    });

    it('rejects a write statement before touching the database', async () => {
      const created = await createDatasource(input('rw'));
      const error = await executeDatasourceQuery(created.id, {
        sql: 'DELETE FROM t',
      }).catch((caught: unknown) => caught);

      expect(error).toMatchObject({ code: 'READ_ONLY_VIOLATION', status: 400 });
      expect((error as Error).message).toBe('DELETE is not allowed in a read-only query');
    });

    it('rejects multiple statements', async () => {
      const created = await createDatasource(input('multi'));
      await expect(
        executeDatasourceQuery(created.id, { sql: 'SELECT 1; DROP TABLE t' }),
      ).rejects.toMatchObject({
        code: 'READ_ONLY_VIOLATION',
        message: 'multiple statements are not allowed',
      });
    });

    it('rejects a blank statement', async () => {
      const created = await createDatasource(input('blank'));
      await expect(executeDatasourceQuery(created.id, { sql: '   ' })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        status: 400,
      });
    });

    it('reports an unknown datasource id', async () => {
      await expect(
        executeDatasourceQuery('data-source-999', { sql: 'SELECT 1' }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    });

    it('rejects unsupported dbtypes before connecting', async () => {
      const created = await createDatasource(input('ora', 'oracle'));
      await expect(listDatasourceTables(created.id)).rejects.toMatchObject({
        code: 'DATASOURCE_DBTYPE_UNSUPPORTED',
        status: 400,
      });
    });

    it('maps driver failures to DRIVER_ERROR and keeps the password out of the message', async () => {
      const created = await createDatasource(input('unreachable'));
      // The ClickHouse client logs its own connection failure to stderr.
      const noise = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const error = await executeDatasourceQuery(created.id, {
        sql: 'SELECT 1',
        timeoutSeconds: 1,
      })
        .catch((caught: unknown) => caught)
        .finally(() => noise.mockRestore());

      expect(error).toMatchObject({ code: 'DRIVER_ERROR', status: 502 });
      expect((error as Error).message).not.toContain(PASSWORD);
    });

    it('fails loudly when an encrypted credential has no key', async () => {
      const created = await createDatasource(input('encrypted'));
      const record = await getStore().datasources.findById(created.id);
      await getStore().datasources.update(created.id, {
        connection: { ...record!.connection, password: 'v1:AAAA:BBBB:CCCC' },
      });

      const savedKey = process.env.DATASOURCE_ENCRYPTION_KEY;
      const savedKeyFile = process.env.DATASOURCE_ENCRYPTION_KEY_FILE;
      delete process.env.DATASOURCE_ENCRYPTION_KEY;
      delete process.env.DATASOURCE_ENCRYPTION_KEY_FILE;
      resetDatasourceKeyCache();
      try {
        await expect(loadDatasourceConfigByIdStrict(created.id)).rejects.toMatchObject({
          code: 'MISSING_KEY',
        });
      } finally {
        if (savedKey === undefined) delete process.env.DATASOURCE_ENCRYPTION_KEY;
        else process.env.DATASOURCE_ENCRYPTION_KEY = savedKey;
        if (savedKeyFile === undefined) delete process.env.DATASOURCE_ENCRYPTION_KEY_FILE;
        else process.env.DATASOURCE_ENCRYPTION_KEY_FILE = savedKeyFile;
        resetDatasourceKeyCache();
      }
    });
  });
}

describeDatasourceProbe('sqlite', initSqlite);

if (mongoUri !== '') {
  describeDatasourceProbe('mongo', initMongo);
}
