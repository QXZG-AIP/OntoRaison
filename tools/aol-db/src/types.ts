export type ToolConfig = { baseUrl: string; timeoutMs: number; pageSize: number };

/** Mirror of `GET /api/datasources` items — connection credentials arrive masked. */
export type DatasourceSummary = {
  id: string;
  name: string;
  description?: string;
  dbtype: string;
  status?: string;
  lastCheckedAt?: string;
  updatedAt: string;
  connection: {
    host?: string;
    port?: string;
    database?: string;
    username?: string;
    password?: string;
    authSource?: string;
    uri?: string;
  };
};

export type DbObjectName = { namespace: string; name: string };

export type DbTableColumn = {
  name: string;
  type: string;
  primary: boolean;
  nullable: boolean;
};

export type QueryResultSet = {
  columns: { name: string; type: string }[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
};

export type TestConnectionResult = {
  ok: boolean;
  message: string;
  latencyMs?: number;
};

export type DatasourceCreateInput = {
  name: string;
  description?: string;
  dbtype: string;
  connection: {
    host?: string;
    port?: string | number;
    database?: string;
    username?: string;
    password?: string;
    uri?: string;
  };
};
