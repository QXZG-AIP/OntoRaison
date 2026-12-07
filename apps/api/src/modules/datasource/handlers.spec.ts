import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { createDatasourceHandlers } from './handlers.js';
import * as service from './service.js';
import { DatasourceError } from './types.js';

vi.mock('./service.js', () => ({
  listDatasources: vi.fn(),
  getDatasource: vi.fn(),
  createDatasource: vi.fn(),
  updateDatasource: vi.fn(),
  deleteDatasource: vi.fn(),
  testDatasource: vi.fn(),
  readDatasourceSchema: vi.fn(),
  listDatasourceTables: vi.fn(),
  listDatasourceViews: vi.fn(),
  readDatasourceColumns: vi.fn(),
  executeDatasourceQuery: vi.fn(),
  lookupDatasourceName: vi.fn(async (id: string) => id),
}));

type FakeResponse = Response & { statusCode: number; payload: unknown };

function fakeResponse(): FakeResponse {
  const res = {
    statusCode: 200,
    payload: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.payload = payload;
      return res;
    },
  };
  return res as unknown as FakeResponse;
}

function request(
  params: Record<string, string>,
  query: Record<string, unknown> = {},
  body: unknown = {},
): Request {
  return { params, query, body } as unknown as Request;
}

const handlers = createDatasourceHandlers();

beforeEach(() => {
  vi.mocked(service.listDatasourceTables).mockReset();
  vi.mocked(service.listDatasourceViews).mockReset();
  vi.mocked(service.readDatasourceColumns).mockReset();
  vi.mocked(service.executeDatasourceQuery).mockReset();
});

describe('tables handler', () => {
  it('returns the table list and forwards the schema parameter', async () => {
    vi.mocked(service.listDatasourceTables).mockResolvedValue({
      tables: [{ namespace: 'demo', name: 'orders' }],
    });
    const res = fakeResponse();

    await handlers.tables(request({ id: 'ds-1' }, { schema: ' reporting ' }), res);

    expect(service.listDatasourceTables).toHaveBeenCalledWith('ds-1', 'reporting');
    expect(res.statusCode).toBe(200);
    expect(res.payload).toEqual({ tables: [{ namespace: 'demo', name: 'orders' }] });
  });

  it('omits a blank schema parameter', async () => {
    vi.mocked(service.listDatasourceTables).mockResolvedValue({ tables: [] });
    const res = fakeResponse();

    await handlers.tables(request({ id: 'ds-1' }, { schema: '   ' }), res);

    expect(service.listDatasourceTables).toHaveBeenCalledWith('ds-1', undefined);
  });
});

describe('views handler', () => {
  it('returns the view list', async () => {
    vi.mocked(service.listDatasourceViews).mockResolvedValue({
      views: [{ namespace: '', name: 'v' }],
    });
    const res = fakeResponse();

    await handlers.views(request({ id: 'ds-1' }), res);

    expect(res.statusCode).toBe(200);
    expect(res.payload).toEqual({ views: [{ namespace: '', name: 'v' }] });
  });
});

describe('columns handler', () => {
  it('requires the table query parameter', async () => {
    const res = fakeResponse();

    await handlers.columns(request({ id: 'ds-1' }), res);

    expect(service.readDatasourceColumns).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(400);
    expect(res.payload).toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('returns columns for a table', async () => {
    vi.mocked(service.readDatasourceColumns).mockResolvedValue({
      table: { namespace: 'public', name: 'orders' },
      columns: [{ name: 'id', type: 'int', primary: true, nullable: false }],
    });
    const res = fakeResponse();

    await handlers.columns(
      request({ id: 'ds-1' }, { table: 'public.orders' }, {}),
      res,
    );

    expect(service.readDatasourceColumns).toHaveBeenCalledWith('ds-1', 'public.orders', undefined);
    expect(res.statusCode).toBe(200);
  });
});

describe('query handler', () => {
  it('passes the body through and returns the result set', async () => {
    vi.mocked(service.executeDatasourceQuery).mockResolvedValue({
      columns: [{ name: 'x', type: '' }],
      rows: [{ x: 1 }],
      rowCount: 1,
      truncated: false,
    });
    const res = fakeResponse();

    await handlers.query(
      request(
        { id: 'ds-1' },
        {},
        { sql: 'SELECT 1 AS x', limit: 10, timeoutSeconds: 5, schema: 'public' },
      ),
      res,
    );

    expect(service.executeDatasourceQuery).toHaveBeenCalledWith('ds-1', {
      sql: 'SELECT 1 AS x',
      limit: 10,
      timeoutSeconds: 5,
      namespace: 'public',
    });
    expect(res.statusCode).toBe(200);
    expect(res.payload).toEqual({
      columns: [{ name: 'x', type: '' }],
      rows: [{ x: 1 }],
      rowCount: 1,
      truncated: false,
    });
  });

  it('forwards language and document for MongoDB queries', async () => {
    vi.mocked(service.executeDatasourceQuery).mockResolvedValue({
      columns: [{ name: '_id', type: 'string' }],
      rows: [{ _id: 'a' }],
      rowCount: 1,
      truncated: false,
    });
    const res = fakeResponse();
    const document = { collection: 'orders', filter: { active: true } };

    await handlers.query(
      request({ id: 'ds-1' }, {}, { language: 'mongodb', document, limit: 10 }),
      res,
    );

    expect(service.executeDatasourceQuery).toHaveBeenCalledWith('ds-1', {
      language: 'mongodb',
      sql: undefined,
      document,
      limit: 10,
      timeoutSeconds: undefined,
      namespace: undefined,
    });
    expect(res.statusCode).toBe(200);
  });

  it('maps a read-only rejection to 400', async () => {
    vi.mocked(service.executeDatasourceQuery).mockRejectedValue(
      new DatasourceError('DELETE is not allowed in a read-only query', 400, 'READ_ONLY_VIOLATION'),
    );
    const res = fakeResponse();

    await handlers.query(request({ id: 'ds-1' }, {}, { sql: 'DELETE FROM t' }), res);

    expect(res.statusCode).toBe(400);
    expect(res.payload).toEqual({
      error: 'DELETE is not allowed in a read-only query',
      code: 'READ_ONLY_VIOLATION',
    });
  });

  it('maps a missing datasource to 404', async () => {
    vi.mocked(service.executeDatasourceQuery).mockRejectedValue(
      new DatasourceError('Datasource not found.', 404, 'NOT_FOUND'),
    );
    const res = fakeResponse();

    await handlers.query(request({ id: 'missing' }, {}, { sql: 'SELECT 1' }), res);

    expect(res.statusCode).toBe(404);
    expect(res.payload).toMatchObject({ code: 'NOT_FOUND' });
  });
});
