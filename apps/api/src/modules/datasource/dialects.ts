import { stripSqlComments } from '@ontology/shared';
import { DatasourceError, type DatasourceType } from './types.js';

/**
 * Pure SQL-dialect helpers for datasource probing and read-only queries.
 * No I/O here: every function is synchronous and unit-testable without a
 * database, which matters because only ClickHouse is smoke-tested (design D7).
 */

export type SqlFamily = 'mysql' | 'postgresql' | 'clickhouse' | 'sqlserver';

export type DbObjectName = { namespace: string; name: string };

export type DbTableColumn = {
  name: string;
  type: string;
  primary: boolean;
  nullable: boolean;
};

export type QueryResultSet = {
  /** `type` is best-effort: drivers that do not expose it cheaply leave it empty. */
  columns: { name: string; type: string }[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
};

/** `sql` uses the family's native placeholder style; `params` is positional. */
export type SqlTemplate = { sql: string; params: string[] };

const FAMILY_BY_TYPE: Partial<Record<DatasourceType, SqlFamily>> = {
  mysql: 'mysql',
  doris: 'mysql',
  hive: 'mysql',
  postgresql: 'postgresql',
  clickhouse: 'clickhouse',
  sqlserver: 'sqlserver',
};

/** Resolves the SQL family; unsupported dbtypes throw before any connection opens. */
export function sqlFamilyOf(dbtype: DatasourceType): SqlFamily {
  const family = FAMILY_BY_TYPE[dbtype];
  if (!family) {
    throw new DatasourceError(
      `Datasource type '${dbtype}' does not support SQL queries.`,
      400,
      'DATASOURCE_DBTYPE_UNSUPPORTED',
    );
  }
  return family;
}

/** Namespace used when the caller does not pass one. */
export function defaultNamespace(
  family: SqlFamily,
  cfg: { dbname: string; schema?: string },
): string | undefined {
  if (family === 'postgresql') {
    return cfg.schema || 'public';
  }
  if (family === 'sqlserver') {
    return undefined;
  }
  return cfg.dbname;
}

type ObjectKind = 'BASE TABLE' | 'VIEW';

function objectListSql(
  family: SqlFamily,
  catalog: string,
  namespace: string | undefined,
  kind: ObjectKind,
): SqlTemplate {
  if (family === 'mysql') {
    return {
      sql: `SELECT TABLE_SCHEMA AS namespace, TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = '${kind}' ORDER BY TABLE_NAME`,
      params: [namespace ?? catalog],
    };
  }
  if (family === 'postgresql') {
    return {
      sql: `SELECT table_schema AS namespace, table_name AS name FROM information_schema.tables WHERE table_catalog = $1 AND table_schema = $2 AND table_type = '${kind}' ORDER BY table_name`,
      params: [catalog, namespace ?? 'public'],
    };
  }
  if (family === 'clickhouse') {
    const engineFilter = kind === 'VIEW' ? "engine LIKE '%View%'" : "engine NOT LIKE '%View%'";
    return {
      sql: `SELECT database AS namespace, name FROM system.tables WHERE database = {p0:String} AND ${engineFilter} ORDER BY name`,
      params: [namespace ?? catalog],
    };
  }
  const schemaFilter = namespace ? ' AND TABLE_SCHEMA = @p1' : '';
  return {
    sql: `SELECT TABLE_SCHEMA AS namespace, TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_CATALOG = @p0 AND TABLE_TYPE = '${kind}'${schemaFilter} ORDER BY TABLE_SCHEMA, TABLE_NAME`,
    params: namespace ? [catalog, namespace] : [catalog],
  };
}

export function tablesSql(
  family: SqlFamily,
  catalog: string,
  namespace?: string,
): SqlTemplate {
  return objectListSql(family, catalog, namespace, 'BASE TABLE');
}

export function viewsSql(
  family: SqlFamily,
  catalog: string,
  namespace?: string,
): SqlTemplate {
  return objectListSql(family, catalog, namespace, 'VIEW');
}

export function columnsSql(
  family: SqlFamily,
  catalog: string,
  namespace: string | undefined,
  table: string,
): SqlTemplate {
  if (family === 'mysql') {
    return {
      sql: 'SELECT COLUMN_NAME AS name, DATA_TYPE AS type, COLUMN_KEY AS columnKey, IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
      params: [namespace ?? catalog, table],
    };
  }
  if (family === 'postgresql') {
    return {
      sql: 'SELECT c.column_name AS name, c.data_type AS type, c.is_nullable AS nullable, CASE WHEN tc.constraint_type = \'PRIMARY KEY\' THEN \'PRI\' ELSE \'\' END AS "columnKey" FROM information_schema.columns c LEFT JOIN information_schema.key_column_usage kcu ON kcu.table_schema = c.table_schema AND kcu.table_name = c.table_name AND kcu.column_name = c.column_name LEFT JOIN information_schema.table_constraints tc ON tc.constraint_schema = kcu.constraint_schema AND tc.constraint_name = kcu.constraint_name AND tc.constraint_type = \'PRIMARY KEY\' WHERE c.table_schema = $1 AND c.table_name = $2 ORDER BY c.ordinal_position',
      params: [namespace ?? 'public', table],
    };
  }
  if (family === 'clickhouse') {
    return {
      sql: 'SELECT name, type, is_in_primary_key AS columnKey FROM system.columns WHERE database = {p0:String} AND table = {p1:String} ORDER BY position',
      params: [namespace ?? catalog, table],
    };
  }
  const schemaFilter = namespace ? ' AND c.TABLE_SCHEMA = @p2' : '';
  return {
    sql: `SELECT c.COLUMN_NAME AS name, c.DATA_TYPE AS type, c.IS_NULLABLE AS nullable, CASE WHEN tc.CONSTRAINT_TYPE = 'PRIMARY KEY' THEN 'PRI' ELSE '' END AS columnKey FROM INFORMATION_SCHEMA.COLUMNS c LEFT JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu ON kcu.TABLE_CATALOG = c.TABLE_CATALOG AND kcu.TABLE_NAME = c.TABLE_NAME AND kcu.COLUMN_NAME = c.COLUMN_NAME LEFT JOIN INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME AND tc.CONSTRAINT_TYPE = 'PRIMARY KEY' WHERE c.TABLE_CATALOG = @p0 AND c.TABLE_NAME = @p1${schemaFilter} ORDER BY c.ORDINAL_POSITION`,
    params: namespace ? [catalog, table, namespace] : [catalog, table],
  };
}

/** Statements that cannot be nested inside a subquery, so they bypass the wrapper. */
const UNWRAPPABLE_LEAD_KEYWORDS: readonly string[] = [
  'SHOW',
  'DESCRIBE',
  'DESC',
  'PRAGMA',
  'EXPLAIN',
];

/**
 * Wraps a read-only query so the server returns at most `limit + 1` rows.
 * The extra row is how truncation is detected without fetching everything.
 *
 * Comments are stripped first: a trailing `-- note` would otherwise swallow the
 * closing parenthesis. Statements that cannot appear inside a subquery
 * (SHOW/DESCRIBE/PRAGMA/EXPLAIN) are returned unwrapped; `toQueryResult` still
 * detects and trims their overflow, they are simply not capped server-side.
 */
export function withRowLimit(sql: string, family: SqlFamily, limit: number): string {
  const inner = stripSqlComments(sql).trim().replace(/;\s*$/, '').trim();
  const lead = /^([A-Za-z]+)/.exec(inner)?.[1].toUpperCase() ?? '';
  if (UNWRAPPABLE_LEAD_KEYWORDS.includes(lead)) {
    return inner;
  }
  const fetch = limit + 1;
  return family === 'sqlserver'
    ? `SELECT TOP ${fetch} * FROM ( ${inner} ) AS _aol_limited`
    : `SELECT * FROM ( ${inner} ) AS _aol_limited LIMIT ${fetch}`;
}

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_$]*$/;

/**
 * Rejects anything that is not a plain unquoted identifier. Values reaching
 * here are interpolated into `options=-c search_path=...`, where a space is
 * enough to append another server setting, so the allowlist is deliberately
 * narrow (no dots, no quotes, no dollar-quoting beyond a trailing `$`).
 */
export function assertSafeIdentifier(value: string, label = 'Identifier'): string {
  const trimmed = value.trim();
  if (!IDENTIFIER_RE.test(trimmed)) {
    throw new DatasourceError(
      `${label} must match [A-Za-z_][A-Za-z0-9_$]*.`,
      400,
      'INVALID_INPUT',
    );
  }
  return trimmed;
}

/**
 * Detects duplicate output column names. Drivers that key rows by column name
 * (ClickHouse JSONEachRow, and the object built from a first row) silently keep
 * only the last duplicate, while MySQL rejects the query outright, so the same
 * statement would behave differently per backend.
 */
export function assertUniqueColumnNames(columns: { name: string }[]): void {
  const seen = new Set<string>();
  for (const column of columns) {
    if (seen.has(column.name)) {
      throw new DatasourceError(
        `Duplicate column name '${column.name}': add a distinct alias to each selected column.`,
        400,
        'AMBIGUOUS_COLUMNS',
      );
    }
    seen.add(column.name);
  }
}

export function parseQualifiedName(
  input: string,
  fallbackNamespace?: string,
): DbObjectName {
  const trimmed = input.trim();
  const parts = trimmed.split('.');
  if (trimmed === '' || parts.length > 2) {
    throw new DatasourceError('Table name must be [namespace.]table.', 400, 'INVALID_INPUT');
  }
  const name = parts[parts.length - 1]?.trim() ?? '';
  if (name === '') {
    throw new DatasourceError('Table name must be [namespace.]table.', 400, 'INVALID_INPUT');
  }
  const namespace =
    parts.length === 2 ? (parts[0]?.trim() ?? '') : (fallbackNamespace?.trim() ?? '');
  return { namespace, name };
}

type ObjectRow = { namespace?: unknown; name?: unknown };

export function rowsToObjectNames(rows: unknown): DbObjectName[] {
  if (!Array.isArray(rows)) {
    return [];
  }
  return rows.flatMap((row) => {
    const record = row as ObjectRow | null;
    if (!record || typeof record !== 'object') {
      return [];
    }
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    if (!name) {
      return [];
    }
    const namespace =
      typeof record.namespace === 'string' ? record.namespace.trim() : '';
    return [{ namespace, name }];
  });
}

type ColumnRow = {
  name?: unknown;
  type?: unknown;
  columnKey?: unknown;
  nullable?: unknown;
};

function isPrimaryKey(columnKey: unknown): boolean {
  return columnKey === 'PRI' || columnKey === 1 || columnKey === '1' || columnKey === true;
}

function isNullable(value: unknown, family: SqlFamily, type: string): boolean {
  if (family === 'clickhouse') {
    return type.startsWith('Nullable(');
  }
  return value === 'YES' || value === true || value === 'true';
}

export function rowsToTableColumns(rows: unknown, family: SqlFamily): DbTableColumn[] {
  if (!Array.isArray(rows)) {
    return [];
  }
  return rows.flatMap((row) => {
    const record = row as ColumnRow | null;
    if (!record || typeof record !== 'object') {
      return [];
    }
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    if (!name) {
      return [];
    }
    const type = typeof record.type === 'string' ? record.type.trim() : '';
    return [
      {
        name,
        type,
        primary: isPrimaryKey(record.columnKey),
        nullable: isNullable(record.nullable, family, type),
      },
    ];
  });
}

export function toQueryResult(
  columns: { name: string; type: string }[],
  rows: Record<string, unknown>[],
  limit: number,
): QueryResultSet {
  assertUniqueColumnNames(columns);
  const truncated = rows.length > limit;
  const kept = truncated ? rows.slice(0, limit) : rows;
  return { columns, rows: kept, rowCount: kept.length, truncated };
}

export function clickhouseParams(params: string[]): Record<string, string> {
  return Object.fromEntries(params.map((value, index) => [`p${index}`, value]));
}
