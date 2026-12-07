export const DATASOURCE_DB_TYPES = [
  'mysql',
  'postgresql',
  'sqlite',
  'clickhouse',
  'sqlserver',
  'doris',
  'hive',
  'oracle',
  'mongodb',
] as const;

export type DatasourceDbType = (typeof DATASOURCE_DB_TYPES)[number];

export const DATASOURCE_STATUSES = ['ok', 'error', 'untested'] as const;

export type DatasourceStatus = (typeof DATASOURCE_STATUSES)[number];

/** Read-only MongoDB document query payload. `pipeline` is exclusive with find fields. */
export type MongoDocumentQuery = {
  collection: string;
  pipeline?: Record<string, unknown>[];
  filter?: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, 1 | -1>;
  limit?: number;
};

export type DatasourceConnection = {
  host?: string;
  port?: string;
  /** Database name, or the server-side database file path for SQLite. */
  database?: string;
  /** Optional schema/search_path override; when empty the connection default is used. */
  schema?: string;
  username?: string;
  password?: string;
  authSource?: string;
  replicaSet?: string;
  tls?: boolean;
  uri?: string;
};

/** Stored datasource shape. Credentials are plaintext; the API masks on read. */
export type IDatasource = {
  id: string;
  name: string;
  description?: string;
  dbtype: DatasourceDbType;
  connection: DatasourceConnection;
  status?: DatasourceStatus;
  lastCheckedAt?: Date;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
};
