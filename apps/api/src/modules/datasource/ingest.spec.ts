import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express, { type Express } from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getStore, initStorage } from '../../storage/index.js';
import { executeDatasourceQuery } from './service.js';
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
    const post = (route: string, body: unknown) => fetch(baseUrl + route, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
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

});
