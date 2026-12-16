import { mkdtemp, readdirSync, existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { csvDatasourceRoot, runCsvImport } from '../src/importCommand.js';
import type { AolDbClient } from '../src/client.js';

const CSV = `id,name,amount
1,alpha,10
2,beta,20.5
`;

describe('aol-db import', () => {
  let root: string;
  let client: AolDbClient;
  let created: { name: string; database: string }[];

  beforeEach(async () => {
    root = path.join(realpathSync(os.tmpdir()), `onto-db-import-${Date.now()}`);
    await mkdir(root, { recursive: true });
    process.env.SQLITE_DATASOURCE_ROOT = root;
    created = [];
    client = {
      async createDatasource(input) {
        created.push({ name: input.name, database: input.connection.database ?? '' });
        return {
          id: 'data-source-100',
          name: input.name,
          dbtype: 'sqlite',
          status: 'untested',
          updatedAt: '2026-12-15T00:00:00.000Z',
          connection: { database: input.connection.database },
        };
      },
    } as unknown as AolDbClient;
  });

  afterEach(async () => {
    delete process.env.SQLITE_DATASOURCE_ROOT;
    await rm(root, { recursive: true, force: true });
  });

  it('writes the SQLite file inside the datasource root and registers it', async () => {
    const csv = path.join(root, 'input.csv');
    await writeFile(csv, CSV);

    const outcome = await runCsvImport(csv, client, process.env);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.datasourceName).toBe('input');
    expect(outcome.table).toBe('input');
    expect(outcome.rowCount).toBe(2);
    expect(outcome.columnCount).toBe(3);
    expect(outcome.skippedRows).toBe(0);

    expect(created).toHaveLength(1);
    const registered = created[0].database;
    const file = path.join(root, registered);
    expect(existsSync(file)).toBe(true);

    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const count = (db.prepare('SELECT count(*) AS n FROM input').get() as { n: number }).n;
      expect(count).toBe(2);
    } finally {
      db.close();
    }
  });

  it('removes the file when registration fails so no orphan remains', async () => {
    const csv = path.join(root, 'orphan.csv');
    await writeFile(csv, CSV);
    const failing = {
      async createDatasource() {
        throw new Error('name already registered');
      },
    } as unknown as AolDbClient;

    const outcome = await runCsvImport(csv, failing, process.env);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.code).toBe('IMPORT_REGISTRATION_FAILED');
    expect(outcome.message).toContain('name already registered');

    const importsDir = path.join(root, 'imports');
    const leftovers = readdirSync(importsDir).filter((name) => !name.startsWith('.'));
    expect(leftovers).toHaveLength(0);
  });

  it('rejects non-CSV files before touching the datasource root', async () => {
    const xlsx = path.join(root, 'sheet.xlsx');
    await writeFile(xlsx, 'not really xlsx');
    const outcome = await runCsvImport(xlsx, client, process.env);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.code).toBe('USAGE');
    expect(created).toHaveLength(0);
  });

  it('resolves the datasource root the same way the API does', () => {
    expect(csvDatasourceRoot({ SQLITE_DATASOURCE_ROOT: '/tmp/custom' })).toBe('/tmp/custom');
    const fallback = csvDatasourceRoot({});
    expect(fallback.endsWith(path.join('data', 'datasources'))).toBe(true);
  });
});