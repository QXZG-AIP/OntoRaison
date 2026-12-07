import type { MongoDocumentQuery } from '@ontology/shared';
import type {
  DatasourceCreateInput,
  DatasourceSummary,
  DbObjectName,
  DbTableColumn,
  QueryResultSet,
  TestConnectionResult,
  ToolConfig,
} from './types.js';

export const PASSWORD_MASK = '******';

/**
 * Defense in depth: the API already redacts driver errors, but a message can
 * still carry a connection string or an unredacted credential path. Mirrors
 * `apps/api/src/modules/datasource/crypto.ts#redactSecrets`.
 */
export function redactSecrets(message: string): string {
  if (!message) {
    return message;
  }
  return message
    .replace(/(password\s*[=:]\s*)([^\s,;]+)/gi, `$1${PASSWORD_MASK}`)
    .replace(/(pwd\s*[=:]\s*)([^\s,;]+)/gi, `$1${PASSWORD_MASK}`)
    .replace(/(passwd\s*[=:]\s*)([^\s,;]+)/gi, `$1${PASSWORD_MASK}`)
    .replace(/(secret\s*[=:]\s*)([^\s,;]+)/gi, `$1${PASSWORD_MASK}`)
    .replace(/(token\s*[=:]\s*)([^\s,;]+)/gi, `$1${PASSWORD_MASK}`)
    .replace(/(:\/\/[^:/@]+:)([^@/]+)(@)/g, `$1${PASSWORD_MASK}$3`)
    .replace(/v1:[A-Za-z0-9_:\\-]{8,}/g, 'v1:***');
}

export class AolDbError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly exitCode: number,
  ) {
    super(message);
    this.name = 'AolDbError';
  }
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type AolDbClient = {
  listConnections(): Promise<DatasourceSummary[]>;
  resolveConnection(name: string): Promise<DatasourceSummary>;
  listTables(id: string, schema?: string): Promise<DbObjectName[]>;
  listViews(id: string, schema?: string): Promise<DbObjectName[]>;
  describeTable(id: string, table: string, schema?: string): Promise<DbTableColumn[]>;
  query(
    id: string,
    sql: string,
    opts: { limit: number; timeoutSeconds: number; schema?: string },
  ): Promise<QueryResultSet>;
  queryDocument(
    id: string,
    document: MongoDocumentQuery,
    opts: { limit: number; timeoutSeconds: number; schema?: string },
  ): Promise<QueryResultSet>;
  test(id: string): Promise<TestConnectionResult>;
  createDatasource(input: DatasourceCreateInput): Promise<DatasourceSummary>;
  /** POSTs raw CSV to /datasources/import; the API writes the SQLite file. */
  uploadCsv(fileName: string, content: string): Promise<unknown>;
  deleteDatasource(id: string): Promise<void>;
};

function schemaSuffix(separator: '?' | '&', schema: string | undefined): string {
  return schema === undefined || schema === ''
    ? ''
    : `${separator}schema=${encodeURIComponent(schema)}`;
}

/**
 * The HTTP timeout must outlast the server-side query timeout, otherwise a
 * long `--timeout` would abort locally and be misreported as an unreachable
 * API. The request body carries `timeoutSeconds`; this adds the round-trip
 * slack. `base` is the configured `AOL_DB_TIMEOUT_SECONDS` budget.
 */
export function httpTimeoutMs(base: number, serverTimeoutMs?: number): number {
  if (serverTimeoutMs === undefined) {
    return base;
  }
  return Math.max(base, serverTimeoutMs + 5000);
}

export function createClient(config: ToolConfig, fetchImpl: FetchLike = fetch): AolDbClient {
  async function request<T>(
    path: string,
    init: RequestInit = {},
    serverTimeoutMs?: number,
  ): Promise<T> {
    const timeoutMs = httpTimeoutMs(config.timeoutMs, serverTimeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(`${config.baseUrl}${path}`, {
        method: 'GET',
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new AolDbError(
          `Request to ${config.baseUrl} timed out after ${timeoutMs}ms.`,
          'API_TIMEOUT',
          1,
        );
      }
      throw new AolDbError(
        `Cannot reach the ontology API at ${config.baseUrl}. Start it with ./start.sh or set ONTOLOGY_API_BASE_URL.`,
        'API_UNREACHABLE',
        1,
      );
    }

    const text = await response.text();
    if (!response.ok) {
      let payload: { error?: unknown; code?: unknown } | undefined;
      try {
        payload = JSON.parse(text) as { error?: unknown; code?: unknown };
      } catch {
        payload = undefined;
      }
      const raw =
        typeof payload?.error === 'string' && payload.error !== ''
          ? payload.error
          : `HTTP ${response.status}`;
      const code =
        typeof payload?.code === 'string' && payload.code !== ''
          ? payload.code
          : 'DRIVER_ERROR';
      throw new AolDbError(redactSecrets(raw), code, 1);
    }
    return (text === '' ? {} : JSON.parse(text)) as T;
  }

  function post(path: string, body: unknown, serverTimeoutMs?: number): Promise<unknown> {
    return request(
      path,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
      serverTimeoutMs,
    );
  }

  return {
    async listConnections() {
      const payload = await request<{ datasources?: DatasourceSummary[] }>('/datasources');
      return payload.datasources ?? [];
    },

    async resolveConnection(name) {
      const wanted = name.trim();
      const matches = (await this.listConnections()).filter(
        (item) => item.name.trim() === wanted,
      );
      if (matches.length === 0) {
        throw new AolDbError(`Datasource '${wanted}' is not registered.`, 'NOT_FOUND', 1);
      }
      if (matches.length > 1) {
        const ids = matches.map((item) => item.id).join(', ');
        throw new AolDbError(
          `Datasource name '${wanted}' matches ${matches.length} records: ${ids}.`,
          'CONNECTION_AMBIGUOUS',
          1,
        );
      }
      return matches[0];
    },

    async listTables(id, schema) {
      const payload = await request<{ tables?: DbObjectName[] }>(
        `/datasources/${encodeURIComponent(id)}/tables${schemaSuffix('?', schema)}`,
      );
      return payload.tables ?? [];
    },

    async listViews(id, schema) {
      const payload = await request<{ views?: DbObjectName[] }>(
        `/datasources/${encodeURIComponent(id)}/views${schemaSuffix('?', schema)}`,
      );
      return payload.views ?? [];
    },

    async describeTable(id, table, schema) {
      const payload = await request<{ columns?: DbTableColumn[] }>(
        `/datasources/${encodeURIComponent(id)}/columns?table=${encodeURIComponent(table)}${schemaSuffix('&', schema)}`,
      );
      return payload.columns ?? [];
    },

    async query(id, sql, opts) {
      const body: Record<string, unknown> = {
        sql,
        limit: opts.limit,
        timeoutSeconds: opts.timeoutSeconds,
      };
      if (opts.schema !== undefined && opts.schema !== '') {
        body.schema = opts.schema;
      }
      return (await post(
        `/datasources/${encodeURIComponent(id)}/query`,
        body,
        opts.timeoutSeconds * 1000,
      )) as QueryResultSet;
    },

    async queryDocument(id, document, opts) {
      const body: Record<string, unknown> = {
        language: 'mongodb',
        document,
        limit: opts.limit,
        timeoutSeconds: opts.timeoutSeconds,
      };
      if (opts.schema !== undefined && opts.schema !== '') {
        body.schema = opts.schema;
      }
      return (await post(
        `/datasources/${encodeURIComponent(id)}/query`,
        body,
        opts.timeoutSeconds * 1000,
      )) as QueryResultSet;
    },

    async test(id) {
      // The server tests with stored credentials; echoing the masked record
      // back would substitute "******" for the real password.
      return (await post('/datasources/test', {
        id,
        connection: {},
      })) as TestConnectionResult;
    },

    async createDatasource(input) {
      const payload = (await post('/datasources', input)) as {
        datasource: DatasourceSummary;
      };
      return payload.datasource;
    },

    async uploadCsv(fileName, content) {
      // Same endpoint the editor's import dialog uses; the API process writes
      // the SQLite file into its own datasource root and registers it.
      return request('/datasources/import', {
        method: 'POST',
        headers: {
          'content-type': 'text/csv',
          'x-file-name': encodeURIComponent(fileName),
        },
        body: content,
      });
    },

    async deleteDatasource(id) {
      await request(`/datasources/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
  };
}
