import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express, { type Express } from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getStore, initStorage } from '../../storage/index.js';
import { executeDatasourceQuery } from './service.js';
import { REPO_ROOT } from '../../storage/config.js';
import * as drivers from './drivers.js';
import { createApiRouter } from '../../routes.js';

/**
 * Integration test for POST /datasources/import through a real express app.
 *
 * Regression: `express.text({ type: 'text/csv' })` is registered before
 * `express.raw`, so a `content-type: text/csv` request body arrives as a
 * **string**, not a Buffer. The handler used to require `Buffer.isBuffer(raw)`,
 * which rejected every real upload (editor dialog and CLI alike) with
 * `CSV_EMPTY` — while the unit suite, which called the handler with mocked
 * objects, stayed green.
 */
describe('POST /datasources/import (real express body parsing)', () => {
  let dir: string;
  let sourceDir: string;
  let app: Express;
  let server: http.Server;
  let baseUrl: string;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'ontology-ingest-'));
    sourceDir = path.join(dir, 'sources');
    process.env.SQLITE_DATASOURCE_ROOT = sourceDir;
    process.env.STORAGE_URL = path.join(dir, 'platform.sqlite');
    await initStorage({ driver: 'sqlite', file: path.join(dir, 'platform.sqlite') });

    // Mirror apps/api/src/index.ts middleware order exactly.
    app = express();
    app.use(express.json({ limit: '4mb' }));
    app.use(express.text({ type: 'text/csv', limit: '24mb' }));
    app.use(express.raw({ type: 'application/octet-stream', limit: '24mb' }));
    vi.stubEnv('AUTH_MODE', 'none');
    app.use(createApiRouter());
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  const post = (route: string, body: unknown) => fetch(baseUrl + route, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });

  const importCsv = (file: string, body: string) => fetch(baseUrl + '/datasources/import', {
    method: 'POST', headers: { 'content-type': 'text/csv', 'x-file-name': encodeURIComponent(file) }, body,
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await getStore().close();
    vi.unstubAllEnvs();
    delete process.env.SQLITE_DATASOURCE_ROOT;
    delete process.env.STORAGE_URL;
    rmSync(dir, { recursive: true, force: true });
  });

  it('accepts a string body produced by express.text for content-type text/csv', async () => {
    const response = await fetch(`${baseUrl}/datasources/import`, {
      method: 'POST',
      headers: { 'content-type': 'text/csv', 'x-file-name': 'orders.csv' },
      body: 'order_id,channel,settled_amount\n1,web,199.00\n2,store,89.50\n',
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      datasource: { id: string; name: string };
      rowCount: number;
      columnCount: number;
    };
    expect(payload.rowCount).toBe(2);
    expect(payload.columnCount).toBe(3);

    // The registered datasource is immediately queryable.
    const result = await executeDatasourceQuery(payload.datasource.id, {
      sql: 'SELECT COUNT(*) AS n FROM orders',
    });
    expect(result.rows[0]).toEqual({ n: 2 });
  });

  it('preserves CSV values and creates a distinct datasource on reimport', async () => {
    for (const attempt of [1, 2]) {
      const response = await fetch(`${baseUrl}/datasources/import`, {
        method: 'POST',
        headers: { 'content-type': 'text/csv', 'x-file-name': encodeURIComponent('销售 明细.csv') },
        body: 'code,amount,note\r\n00123,,"a\nb"\r\n02134,3,ok',
      });
      expect(response.status).toBe(201);
      const { datasource, table } = await response.json() as { datasource: { id: string; name: string }; table: string };
      expect(table).toBe('销售_明细');
      if (attempt === 1) expect(datasource.name).toBe(table);
      else expect(datasource.name).not.toBe(table);
      const result = await executeDatasourceQuery(datasource.id, {
        sql: 'SELECT * FROM "销售_明细" ORDER BY code',
      });
      expect(result.rows).toEqual([{ code: '00123', amount: null, note: 'a\nb' }, { code: '02134', amount: 3, note: 'ok' }]);
    }
  });

  it('still accepts a raw Buffer (octet-stream) body', async () => {
    const response = await fetch(`${baseUrl}/datasources/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'orders.csv' },
      body: 'order_id,channel,settled_amount\n1,web,199.00\n',
    });
    expect(response.status).toBe(201);
  });

  it('rejects an empty body with CSV_EMPTY', async () => {
    const response = await fetch(`${baseUrl}/datasources/import`, {
      method: 'POST',
      headers: { 'content-type': 'text/csv', 'x-file-name': 'empty.csv' },
      body: '',
    });
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { code: string };
    expect(payload.code).toBe('CSV_EMPTY');
  });
  it.each([
    ['code,amount\n', 'CSV_NO_DATA'],
    ['code,amount\na,1\nb,unknown\n', 'CSV_MIXED_TYPE'],
  ])('rejects invalid CSV before writing a file or datasource', async (body, code) => {
    const response = await fetch(`${baseUrl}/datasources/import`, {
      method: 'POST', headers: { 'content-type': 'text/csv' }, body,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
    expect(existsSync(sourceDir)).toBe(false);
    expect(await (await fetch(`${baseUrl}/datasources`)).json()).toEqual({ datasources: [] });
  });

  it('generates a binding candidate from an imported source without inventing a key or persisting it', async () => {
    const imported = await fetch(`${baseUrl}/datasources/import`, {
      method: 'POST',
      headers: { 'content-type': 'text/csv', 'x-file-name': 'events.csv' },
      body: 'channel,amount\nweb,25\nweb,50\n',
    });
    expect(imported.status).toBe(201);
    const reverse = await post('/ontologies/generate/draft', { datasource: 'events' });
    expect(reverse.status).toBe(200);
    const { draft } = await reverse.json();
    expect(draft.warnings.join(' ')).toMatch(/primary keys.*events/);
    expect(draft.binding.content).not.toMatch(/primary:/);
    const created = await post('/ontologies', {
      content: draft.ontology.content, bindingContent: draft.binding.content,
    });
    expect(created.status, await created.clone().text()).toBe(201);
    const { ontology } = await created.json();
    const bindingsPath = '/ontologies/' + ontology.id + '/bindings';
    const before = await (await fetch(baseUrl + bindingsPath)).json();
    expect(before.bindings).toHaveLength(1);
    expect(before.bindings[0].content).toBe(draft.binding.content);
    expect(await getStore().versions.listMeta(ontology.id)).toEqual([]);

    const candidate = await post(bindingsPath + '/from-datasource', { datasource: 'events' });
    expect(candidate.status, await candidate.clone().text()).toBe(200);
    const { binding, validation } = await candidate.json();
    expect(binding.content).toContain('channel: channel');
    expect(binding.content).not.toMatch(/primary:/);
    expect(validation.errors.some((issue: { code: string }) => issue.code === 'B10')).toBe(true);
    expect(await (await fetch(baseUrl + bindingsPath)).json()).toEqual(before);
  });

  it('uses the repo-relative datasource root even when launched from the API directory', async () => {
    const cwd = process.cwd();
    process.env.SQLITE_DATASOURCE_ROOT = path.relative(REPO_ROOT, sourceDir);
    try {
      process.chdir(path.join(REPO_ROOT, 'apps/api'));
      const result = await importCsv('orders.csv', 'amount\n25\n');
      expect(result.status, await result.clone().text()).toBe(201);
      const { datasource } = await result.json();
      expect((await executeDatasourceQuery(datasource.id, { sql: 'SELECT amount FROM orders' })).rows)
        .toEqual([{ amount: 25 }]);
    } finally {
      process.chdir(cwd);
    }
  });

  it('can persist a reverse draft with Chinese physical names and read its physical schema', async () => {
    mkdirSync(sourceDir, { recursive: true });
    const db = new DatabaseSync(path.join(sourceDir, 'retail.sqlite'));
    db.exec('CREATE TABLE "销售明细" ("单号" INTEGER PRIMARY KEY, "金额" REAL)');
    db.close();
    const registered = await post('/datasources', {
      name: '销售库', dbtype: 'sqlite', connection: { database: 'retail.sqlite' },
    });
    expect(registered.status).toBe(201);
    const generated = await post('/ontologies/generate/draft', { datasource: '销售库' });
    expect(generated.status, await generated.clone().text()).toBe(200);
    const { draft } = await generated.json();
    expect(draft.coverage).toMatchObject({ matched: 1, unmatchedTables: [] });
    expect(draft.ontology.content).toContain('Generated from column 金额');
    expect(draft.binding.content).toContain('.tables.销售明细');
    expect(draft.binding.content).toMatch(/Column_[a-f0-9_]+: 金额/);
    const saved = await post('/ontologies', { content: draft.ontology.content, bindingContent: draft.binding.content });
    expect(saved.status, await saved.clone().text()).toBe(201);
  });

  it('generates a Chinese CSV candidate and does not match punctuation-only AOL names to it', async () => {
    expect((await importCsv('销售.csv', '金额\n25\n')).status).toBe(201);
    const { draft } = await (await post('/ontologies/generate/draft', { datasource: '销售' })).json();
    expect(draft.coverage.matched).toBe(1);
    expect(draft.binding.content).not.toContain('primary:');
    const created = await post('/ontologies', {
      content: 'ontology: unrelated\nversion: 1.0.0\ndisplayName: Unrelated\nclasses:\n  _: {}\n',
    });
    expect(created.status, await created.clone().text()).toBe(201);
    const { ontology } = await created.json();
    const result = await post('/ontologies/' + ontology.id + '/bindings/from-datasource', { datasource: '销售' });
    expect(result.status).toBe(200);
    expect((await result.json()).binding.content).not.toContain('classBindings:');
  });

  it('redacts driver error details on both schema-based draft endpoints', async () => {
    expect((await importCsv('events.csv', 'amount\n25\n')).status).toBe(201);
    const { ontology } = await (await post('/ontologies', { displayName: 'Fixture' })).json();
    const schema = vi.spyOn(drivers, 'listDatabaseSchema').mockRejectedValue(new Error('Connection failed password=fixture-only'));
    try {
      for (const route of ['/ontologies/generate/draft', '/ontologies/' + ontology.id + '/bindings/from-datasource']) {
        const response = await post(route, { datasource: 'events' });
        expect(response.status).toBe(502);
        const body = await response.json();
        expect(body.code).toBe('DRIVER_ERROR');
        expect(body.message).toContain('Connection failed');
        expect(body.message).not.toContain('fixture-only');
      }
    } finally {
      schema.mockRestore();
    }
  });

  it('ignores a non-scalar search parameter instead of handing it to the analysis repository', async () => {
    const { ontology } = await (await post('/ontologies', { displayName: 'Search Fixture' })).json();
    const response = await fetch(baseUrl + '/ontologies/' + ontology.id + '/analyses?search=a&search=b');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ analyses: [] });
  });

});
