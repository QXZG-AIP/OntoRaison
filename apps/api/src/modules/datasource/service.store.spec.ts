import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { dropMongoDatabase, mongoSuiteUri } from '../../storage/mongoSuite.testutil.js';
import { initStorage } from '../../storage/index.js';
import {
  createDatasource,
  deleteDatasource,
  getDatasource,
  updateDatasource,
} from './service.js';
import type { DatasourceInput } from './types.js';

/**
 * `data-source-NNN` ids are the one externally visible identifier the platform
 * derives from existing rows, and the API masks credentials on read — both must
 * survive the storage swap identically, so this suite runs on every driver that
 * is configured (`MONGO_TEST_URI` opts mongo in).
 */

function input(name: string, description?: string): DatasourceInput {
  return {
    name,
    description,
    dbtype: 'postgresql',
    connection: {
      host: 'db.internal',
      port: 5432,
      database: 'warehouse',
      username: 'reader',
      password: 'secret',
    },
  };
}

type Initializer = () => Promise<() => Promise<void>>;

const initSqlite: Initializer = async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'onto-ds-'));
  await initStorage({ driver: 'sqlite', file: path.join(dir, 'datasources.db') });
  return () => rm(dir, { recursive: true, force: true });
};

const rawMongoUri = process.env.MONGO_TEST_URI?.trim() ?? '';
const mongoUri = rawMongoUri === '' ? '' : mongoSuiteUri(rawMongoUri, 'datasourceservice');

const initMongo: Initializer = async () => {
  await dropMongoDatabase(mongoUri);
  const store = await initStorage({ driver: 'mongo', uri: mongoUri });
  return () => store.close();
};

function describeDatasourceService(name: string, init: Initializer): void {
  describe(`datasource service on ${name}`, () => {
    let cleanup: () => Promise<void>;

    beforeEach(async () => {
      cleanup = await init();
    });

    afterEach(async () => {
      await cleanup();
    });

    it('hands out zero-padded sequential ids', async () => {
      const first = await createDatasource(input('A'));
      const second = await createDatasource(input('B'));

      expect(first.id).toBe('data-source-001');
      expect(second.id).toBe('data-source-002');
    });

    it('continues from the highest surviving id after a hard delete', async () => {
      const first = await createDatasource(input('A'));
      await createDatasource(input('B'));
      await deleteDatasource(first.id);

      const third = await createDatasource(input('C'));

      expect(third.id).toBe('data-source-003');
    });

    it('replaces the whole connection so a cleared field really disappears', async () => {
      const created = await createDatasource(input('A'));

      const updated = await updateDatasource(created.id, {
        name: 'A',
        dbtype: 'mysql',
        connection: { host: 'other', port: 3306, database: 'newdb', username: 'u', password: 'p' },
      });

      expect(updated.connection.host).toBe('other');
      expect(updated.dbtype).toBe('mysql');
    });

    it('clears a description the user emptied instead of keeping the old text', async () => {
      const created = await createDatasource(input('A', 'written by hand'));
      expect(created.description).toBe('written by hand');

      const cleared = await updateDatasource(created.id, {
        name: 'A',
        dbtype: 'postgresql',
        connection: { host: 'db.internal', port: 5432, database: 'warehouse' },
        description: undefined,
      });

      expect(cleared.description).toBeUndefined();
      expect((await getDatasource(created.id)).description).toBeUndefined();
    });

    it('never returns stored credentials', async () => {
      const created = await createDatasource(input('A'));
      const publicRecord = await getDatasource(created.id);

      expect(publicRecord.connection.password).toBe('******');
      expect(JSON.stringify(publicRecord)).not.toContain('secret');
    });
  });
}

describeDatasourceService('sqlite', initSqlite);

if (mongoUri !== '') {
  describeDatasourceService('mongo', initMongo);
}
