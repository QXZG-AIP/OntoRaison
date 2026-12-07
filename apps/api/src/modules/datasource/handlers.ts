import type { RequestHandler } from 'express';
import { DatasourceError } from './types.js';
import type { DatasourceInput, QueryRequest } from './types.js';
import {
  createDatasource,
  deleteDatasource,
  executeDatasourceQuery,
  getDatasource,
  listDatasourceTables,
  listDatasourceViews,
  listDatasources,
  readDatasourceColumns,
  readDatasourceSchema,
  testDatasource,
  updateDatasource,
} from './service.js';
import { redactSecrets } from './crypto.js';
import { lookupDatasourceName } from './service.js';
import { respondDuplicateKey } from '../../storage/errors.js';
import { recordQuery, readQueryLog } from './queryLog.js';

export type DatasourceHandlers = {
  list: RequestHandler;
  getOne: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
  test: RequestHandler;
  schema: RequestHandler;
  tables: RequestHandler;
  views: RequestHandler;
  columns: RequestHandler;
  query: RequestHandler;
};

function sendError(res: Parameters<RequestHandler>[1], error: unknown): void {
  if (error instanceof DatasourceError) {
    res.status(error.status).json({
      error: redactSecrets(error.message),
      code: error.code,
      ...(error.failureCode ? { failureCode: error.failureCode } : {}),
      ...(error.hint ? { hint: error.hint } : {}),
    });
    return;
  }
  if (respondDuplicateKey(res, error)) {
    return;
  }

  const message =
    error instanceof Error ? redactSecrets(error.message) : 'Unexpected datasource error.';
  res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
}

function readBody(req: Parameters<RequestHandler>[0]): DatasourceInput & { id?: string } {
  return (req.body ?? {}) as DatasourceInput & { id?: string };
}

/** `schema` is the public query-parameter name; services call it `namespace`. */
function readNamespace(req: Parameters<RequestHandler>[0]): string | undefined {
  const raw = (req.query ?? {}).schema;
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function createDatasourceHandlers(): DatasourceHandlers {
  const list: RequestHandler = async (_req, res) => {
    try {
      const datasources = await listDatasources();
      res.status(200).json({ datasources });
    } catch (error) {
      sendError(res, error);
    }
  };

  const getOne: RequestHandler = async (req, res) => {
    try {
      const datasource = await getDatasource(String(req.params.id));
      res.status(200).json({ datasource });
    } catch (error) {
      sendError(res, error);
    }
  };

  const create: RequestHandler = async (req, res) => {
    try {
      const datasource = await createDatasource(readBody(req));
      res.status(201).json({ datasource });
    } catch (error) {
      sendError(res, error);
    }
  };

  const update: RequestHandler = async (req, res) => {
    try {
      const datasource = await updateDatasource(String(req.params.id), readBody(req));
      res.status(200).json({ datasource });
    } catch (error) {
      sendError(res, error);
    }
  };

  const remove: RequestHandler = async (req, res) => {
    try {
      const result = await deleteDatasource(String(req.params.id));
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  const test: RequestHandler = async (req, res) => {
    try {
      const result = await testDatasource(readBody(req));
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  const schema: RequestHandler = async (req, res) => {
    try {
      const result = await readDatasourceSchema(String(req.params.id));
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  const tables: RequestHandler = async (req, res) => {
    try {
      const result = await listDatasourceTables(String(req.params.id), readNamespace(req));
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  const views: RequestHandler = async (req, res) => {
    try {
      const result = await listDatasourceViews(String(req.params.id), readNamespace(req));
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  const columns: RequestHandler = async (req, res) => {
    try {
      const raw = (req.query ?? {}).table;
      const table = typeof raw === 'string' ? raw.trim() : '';
      if (table === '') {
        throw new DatasourceError(
          'Query parameter "table" is required.',
          400,
          'INVALID_INPUT',
        );
      }
      const result = await readDatasourceColumns(
        String(req.params.id),
        table,
        readNamespace(req),
      );
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  const query: RequestHandler = async (req, res) => {
    const datasourceId = String(req.params.id);
    const body = (req.body ?? {}) as QueryRequest;
    const sql = typeof body.sql === 'string' ? body.sql : '';
    const startedAt = Date.now();
    try {
      const result = await executeDatasourceQuery(datasourceId, {
        language: body.language,
        sql: body.sql,
        document: body.document,
        limit: body.limit,
        timeoutSeconds: body.timeoutSeconds,
        namespace: typeof body.schema === 'string' ? body.schema.trim() || undefined : undefined,
      });
      recordQuery({
        datasourceId,
        datasourceName: await lookupDatasourceName(datasourceId),
        sql,
        rowCount: result.rowCount,
        durationMs: Date.now() - startedAt,
      });
      res.status(200).json(result);
    } catch (error) {
      recordQuery({
        datasourceId,
        datasourceName: await lookupDatasourceName(datasourceId),
        sql,
        rowCount: null,
        durationMs: Date.now() - startedAt,
        error: error instanceof DatasourceError ? `${error.code} ${error.message}` : 'INTERNAL_ERROR',
      });
      sendError(res, error);
    }
  };
  return {
    list,
    getOne,
    create,
    update,
    remove,
    test,
    schema,
    tables,
    views,
    columns,
    query,
  };
}
