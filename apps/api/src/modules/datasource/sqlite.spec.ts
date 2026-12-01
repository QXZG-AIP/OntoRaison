import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getStore, initStorage } from '../../storage/index.js';
import { listTableColumns } from './drivers.js';
import {
  createDatasource, executeDatasourceQuery, listDatasourceTables, listDatasourceViews,
  loadDatasourceConfigByName, readDatasourceColumns, readDatasourceSchema, testDatasource, updateDatasource,
} from './service.js';

let dir: string;
let sourceDir: string;
const input = { name: 'practice', dbtype: 'sqlite' as const, connection: { database: 'test.sqlite' } };

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'ontology-sqlite-source-'));
  sourceDir = path.join(dir, 'sources');
  mkdirSync(sourceDir);
  vi.stubEnv('SQLITE_DATASOURCE_ROOT', sourceDir);
  vi.stubEnv('STORAGE_URL', path.join(dir, 'platform.sqlite'));
  const db = new DatabaseSync(path.join(sourceDir, 'test.sqlite'));
  db.exec(`
    CREATE TABLE orders (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL, date TIMESTAMP);
    CREATE VIEW recent AS SELECT id, amount FROM orders;
    INSERT INTO orders VALUES (1, 20, '2026-10-01'), (2, 9007199254740993, NULL);
  `);
  db.close();
  await initStorage({ driver: 'sqlite', file: path.join(dir, 'platform.sqlite') });
});

afterEach(async () => {
  await getStore().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('SQLite file datasources', () => {
  it('registers without credentials and supports connection tests, metadata, and binding lookup', async () => {
    const source = await createDatasource(input);
    expect(source.connection).toMatchObject({ database: 'test.sqlite', username: undefined, password: undefined });
    expect(await testDatasource({ ...input, id: source.id, connection: {} })).toMatchObject({ ok: true });
    expect(await listDatasourceTables(source.id)).toEqual({ tables: [{ namespace: 'main', name: 'orders' }] });
    expect(await listDatasourceViews(source.id)).toEqual({ views: [{ namespace: 'main', name: 'recent' }] });
    const { columns } = await readDatasourceColumns(source.id, 'main.orders');
    expect(columns).toEqual([
      { name: 'id', type: 'integer', primary: true, nullable: false },
      { name: 'amount', type: 'integer', primary: false, nullable: false },
      { name: 'date', type: 'timestamp', primary: false, nullable: true },
    ]);
    expect((await readDatasourceSchema(source.id)).tables[0].columns).toHaveLength(3);
    const config = await loadDatasourceConfigByName(source.name);
    expect(await listTableColumns(config!, 'orders')).toEqual(columns);
  });

  it('enforces read-only SQL, honours row limits, and preserves large integers', async () => {
    const source = await createDatasource(input);
    expect(await executeDatasourceQuery(source.id, { sql: 'SELECT id, amount FROM recent ORDER BY id', limit: 1 }))
      .toMatchObject({ rows: [{ id: 1, amount: 20 }], truncated: true, rowCount: 1 });
    expect(await executeDatasourceQuery(source.id, { sql: 'SELECT amount FROM orders WHERE id = 2' }))
      .toMatchObject({ rows: [{ amount: '9007199254740993' }] });
    await expect(executeDatasourceQuery(source.id, { sql: 'DELETE FROM orders' }))
      .rejects.toMatchObject({ code: 'READ_ONLY_VIOLATION' });
  });

  it('rejects out-of-directory files and fails missing files without creating them', async () => {
    await expect(createDatasource({ ...input, connection: { database: '../platform.sqlite' } }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const missing = await createDatasource({ ...input, connection: { database: 'missing.sqlite' } });
    expect(await testDatasource({ ...input, id: missing.id, connection: {} })).toMatchObject({ ok: false });
    writeFileSync(path.join(dir, 'outside.sqlite'), 'invalid');
    symlinkSync(path.join(dir, 'outside.sqlite'), path.join(sourceDir, 'link.sqlite'));
    const updated = await updateDatasource(missing.id, { ...input, connection: { database: 'link.sqlite' } });
    expect(updated.status).toBe('untested');
    expect(await testDatasource({ ...input, id: updated.id, connection: {} })).toMatchObject({ ok: false });
  });
});
