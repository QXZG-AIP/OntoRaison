import type { ConnectionFailureCode } from './connectionDiagnostics.js';
import {
  DATASOURCE_DB_TYPES,
  type DatasourceDbType,
  type MongoDocumentQuery,
} from '@ontology/shared';

export const DATASOURCE_TYPES = DATASOURCE_DB_TYPES;
export type DatasourceType = DatasourceDbType;

export const DATASOURCE_STATUSES = ['ok', 'error', 'untested'] as const;

export type DatasourceStatus = (typeof DATASOURCE_STATUSES)[number];

export const PASSWORD_MASK = '******';

export const CIPHERTEXT_PREFIX = 'v1:';

export type DatasourceConnectionPublic = {
  host?: string;
  port?: string;
  database?: string;
  schema?: string;
  /** Always masked in API responses when present */
  username?: typeof PASSWORD_MASK;
  /** Always masked in API responses when present */
  password?: typeof PASSWORD_MASK;
  authSource?: string;
  replicaSet?: string;
  tls?: boolean;
  /** Always masked when present — URI may contain credentials */
  uri?: typeof PASSWORD_MASK;
};

export type DatasourceConnectionInput = {
  host?: string;
  port?: string | number;
  database?: string;
  schema?: string;
  username?: string;
  password?: string;
  authSource?: string;
  replicaSet?: string;
  tls?: boolean;
  uri?: string;
};

export type DatasourcePublic = {
  id: string;
  name: string;
  description?: string;
  dbtype: DatasourceType;
  connection: DatasourceConnectionPublic;
  status?: DatasourceStatus;
  lastCheckedAt?: string;
  updatedAt: string;
};

export type DatasourceInput = {
  name: string;
  description?: string;
  dbtype: DatasourceType;
  connection: DatasourceConnectionInput;
};

export type DecryptedConnectionConfig = {
  type: DatasourceType;
  host: string;
  port: number;
  dbname: string;
  schema?: string;
  username: string;
  password: string;
  authSource?: string;
  replicaSet?: string;
  tls?: boolean;
  uri?: string;
  protocol?: string;
};

export type TestConnectionResult = {
  ok: boolean;
  message: string;
  latencyMs?: number;
  /** Stable reason for a failed test; the web layer localizes by this code. */
  code?: ConnectionFailureCode;
  /** Exactly one recovery action for a failed test. */
  hint?: string;
  /** Redacted driver output, for the "details" disclosure. */
  detail?: string;
};

export type QueryLanguage = 'sql' | 'mongodb';

export type QueryRequest = {
  /** Defaults to `sql` for backward compatibility. */
  language?: QueryLanguage;
  sql?: string;
  /** Required when `language` is `mongodb`. */
  document?: MongoDocumentQuery;
  limit?: number;
  timeoutSeconds?: number;
  /** Public name for the service's `namespace` argument. */
  schema?: string;
};

export type DatasourceErrorCode =
  | 'NOT_CONFIGURED'
  | 'MISSING_KEY'
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'WRITE_FAILED'
  | 'PLAINTEXT_CREDENTIAL'
  | 'DECRYPT_FAILED'
  | 'DRIVER_ERROR'
  | 'READ_ONLY_VIOLATION'
  | 'AMBIGUOUS_COLUMNS'
  | 'QUERY_LANGUAGE_MISMATCH'
  | 'INTERNAL_ERROR'
  | 'DATASOURCE_DBTYPE_UNSUPPORTED';

export class DatasourceError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: DatasourceErrorCode,
    /** One recovery action for the person reading the message. */
    public readonly hint?: string,
    /** Stable connection reason, when the failure came from the database. */
    public readonly failureCode?: ConnectionFailureCode,
  ) {
    super(message);
    this.name = 'DatasourceError';
  }
}
