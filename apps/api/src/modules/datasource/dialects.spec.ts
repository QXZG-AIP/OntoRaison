import { describe, expect, it } from 'vitest';
import {
  assertSafeIdentifier,
  assertUniqueColumnNames,
  clickhouseParams,
  columnsSql,
  defaultNamespace,
  parseQualifiedName,
  rowsToObjectNames,
  rowsToTableColumns,
  sqlFamilyOf,
  tablesSql,
  toQueryResult,
  viewsSql,
  withRowLimit,
} from './dialects.js';
import type { DatasourceType } from './types.js';

describe('sqlFamilyOf', () => {
  it('maps the supported dbtypes onto four families', () => {
    expect(sqlFamilyOf('mysql')).toBe('mysql');
    expect(sqlFamilyOf('doris')).toBe('mysql');
    expect(sqlFamilyOf('hive')).toBe('mysql');
    expect(sqlFamilyOf('postgresql')).toBe('postgresql');
    expect(sqlFamilyOf('clickhouse')).toBe('clickhouse');
    expect(sqlFamilyOf('sqlserver')).toBe('sqlserver');
  });

  it('rejects oracle and mongodb before any connection', () => {
    for (const type of ['oracle', 'mongodb'] as DatasourceType[]) {
      expect(() => sqlFamilyOf(type)).toThrowError(
        expect.objectContaining({ code: 'DATASOURCE_DBTYPE_UNSUPPORTED', status: 400 }),
      );
    }
  });
});

describe('defaultNamespace', () => {
  it('follows each family', () => {
    expect(defaultNamespace('postgresql', { dbname: 'warehouse' })).toBe('public');
    expect(defaultNamespace('postgresql', { dbname: 'warehouse', schema: 'sales' })).toBe('sales');
    expect(defaultNamespace('mysql', { dbname: 'erp' })).toBe('erp');
    expect(defaultNamespace('clickhouse', { dbname: 'demo' })).toBe('demo');
    expect(defaultNamespace('sqlserver', { dbname: 'erp' })).toBeUndefined();
  });
});

describe('tablesSql', () => {
  it('builds mysql tables SQL', () => {
    expect(tablesSql('mysql', 'erp')).toEqual({
      sql:
        "SELECT TABLE_SCHEMA AS namespace, TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
      params: ['erp'],
    });
    expect(tablesSql('mysql', 'erp', 'sales').params).toEqual(['sales']);
  });

  it('builds postgresql tables SQL', () => {
    expect(tablesSql('postgresql', 'warehouse')).toEqual({
      sql:
        "SELECT table_schema AS namespace, table_name AS name FROM information_schema.tables WHERE table_catalog = $1 AND table_schema = $2 AND table_type = 'BASE TABLE' ORDER BY table_name",
      params: ['warehouse', 'public'],
    });
    expect(tablesSql('postgresql', 'warehouse', 'sales').params).toEqual(['warehouse', 'sales']);
  });

  it('builds clickhouse tables SQL', () => {
    expect(tablesSql('clickhouse', 'demo')).toEqual({
      sql:
        "SELECT database AS namespace, name FROM system.tables WHERE database = {p0:String} AND engine NOT LIKE '%View%' ORDER BY name",
      params: ['demo'],
    });
  });

  it('builds sqlserver tables SQL with and without a namespace', () => {
    expect(tablesSql('sqlserver', 'erp')).toEqual({
      sql:
        "SELECT TABLE_SCHEMA AS namespace, TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_CATALOG = @p0 AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_SCHEMA, TABLE_NAME",
      params: ['erp'],
    });
    expect(tablesSql('sqlserver', 'erp', 'dbo')).toEqual({
      sql:
        "SELECT TABLE_SCHEMA AS namespace, TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_CATALOG = @p0 AND TABLE_TYPE = 'BASE TABLE' AND TABLE_SCHEMA = @p1 ORDER BY TABLE_SCHEMA, TABLE_NAME",
      params: ['erp', 'dbo'],
    });
  });
});

describe('viewsSql', () => {
  it('targets views in every family', () => {
    expect(viewsSql('mysql', 'erp').sql).toContain("TABLE_TYPE = 'VIEW'");
    expect(viewsSql('postgresql', 'warehouse').sql).toContain("table_type = 'VIEW'");
    expect(viewsSql('clickhouse', 'demo')).toEqual({
      sql:
        "SELECT database AS namespace, name FROM system.tables WHERE database = {p0:String} AND engine LIKE '%View%' ORDER BY name",
      params: ['demo'],
    });
    expect(viewsSql('sqlserver', 'erp').sql).toContain("TABLE_TYPE = 'VIEW'");
  });
});

describe('columnsSql', () => {
  it('builds mysql columns SQL', () => {
    expect(columnsSql('mysql', 'erp', undefined, 'orders')).toEqual({
      sql:
        'SELECT COLUMN_NAME AS name, DATA_TYPE AS type, COLUMN_KEY AS columnKey, IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
      params: ['erp', 'orders'],
    });
  });

  it('builds postgresql columns SQL', () => {
    expect(columnsSql('postgresql', 'warehouse', undefined, 'orders')).toEqual({
      sql:
        "SELECT c.column_name AS name, c.data_type AS type, c.is_nullable AS nullable, CASE WHEN tc.constraint_type = 'PRIMARY KEY' THEN 'PRI' ELSE '' END AS \"columnKey\" FROM information_schema.columns c LEFT JOIN information_schema.key_column_usage kcu ON kcu.table_schema = c.table_schema AND kcu.table_name = c.table_name AND kcu.column_name = c.column_name LEFT JOIN information_schema.table_constraints tc ON tc.constraint_schema = kcu.constraint_schema AND tc.constraint_name = kcu.constraint_name AND tc.constraint_type = 'PRIMARY KEY' WHERE c.table_schema = $1 AND c.table_name = $2 ORDER BY c.ordinal_position",
      params: ['public', 'orders'],
    });
  });

  it('builds clickhouse columns SQL', () => {
    expect(columnsSql('clickhouse', 'demo', undefined, 'orders')).toEqual({
      sql:
        'SELECT name, type, is_in_primary_key AS columnKey FROM system.columns WHERE database = {p0:String} AND table = {p1:String} ORDER BY position',
      params: ['demo', 'orders'],
    });
  });

  it('builds sqlserver columns SQL with and without a namespace', () => {
    expect(columnsSql('sqlserver', 'erp', undefined, 'orders').params).toEqual(['erp', 'orders']);
    expect(columnsSql('sqlserver', 'erp', 'dbo', 'orders').params).toEqual(['erp', 'orders', 'dbo']);
    expect(columnsSql('sqlserver', 'erp', 'dbo', 'orders').sql).toContain(
      'AND c.TABLE_SCHEMA = @p2',
    );
  });
});

describe('withRowLimit', () => {
  it('wraps mysql, postgresql and clickhouse with LIMIT', () => {
    expect(withRowLimit('SELECT 1;', 'mysql', 2)).toBe(
      'SELECT * FROM ( SELECT 1 ) AS _aol_limited LIMIT 3',
    );
    expect(withRowLimit('SELECT 1', 'postgresql', 2)).toBe(
      'SELECT * FROM ( SELECT 1 ) AS _aol_limited LIMIT 3',
    );
    expect(withRowLimit('SELECT 1', 'clickhouse', 2)).toBe(
      'SELECT * FROM ( SELECT 1 ) AS _aol_limited LIMIT 3',
    );
  });

  it('wraps sqlserver with TOP', () => {
    expect(withRowLimit('SELECT 1', 'sqlserver', 2)).toBe(
      'SELECT TOP 3 * FROM ( SELECT 1 ) AS _aol_limited',
    );
  });

  it('strips a trailing semicolon and surrounding whitespace', () => {
    expect(withRowLimit('  SELECT 1 ;  ', 'mysql', 0)).toBe(
      'SELECT * FROM ( SELECT 1 ) AS _aol_limited LIMIT 1',
    );
  });

  it('removes comments so a trailing `--` cannot swallow the closing paren', () => {
    expect(withRowLimit('SELECT 1 AS x -- note', 'clickhouse', 2)).toBe(
      'SELECT * FROM ( SELECT 1 AS x ) AS _aol_limited LIMIT 3',
    );
    expect(withRowLimit('SELECT 1 AS x; -- done', 'mysql', 2)).toBe(
      'SELECT * FROM ( SELECT 1 AS x ) AS _aol_limited LIMIT 3',
    );
    expect(withRowLimit('SELECT 1 /* c */', 'postgresql', 2)).toBe(
      'SELECT * FROM ( SELECT 1 ) AS _aol_limited LIMIT 3',
    );
  });

  it('keeps string literals intact while stripping comments', () => {
    expect(withRowLimit("SELECT '-- not a comment' AS x", 'clickhouse', 1)).toBe(
      "SELECT * FROM ( SELECT '-- not a comment' AS x ) AS _aol_limited LIMIT 2",
    );
  });

  it('returns statements that cannot be nested in a subquery unwrapped', () => {
    for (const statement of [
      'SHOW TABLES',
      'DESCRIBE orders',
      'DESC orders',
      'PRAGMA table_info(orders)',
      'EXPLAIN SELECT 1',
    ]) {
      expect(withRowLimit(statement, 'clickhouse', 2)).toBe(statement);
    }
    expect(withRowLimit('show tables;', 'mysql', 2)).toBe('show tables');
  });
});

describe('assertSafeIdentifier', () => {
  it('accepts plain identifiers', () => {
    expect(assertSafeIdentifier('public')).toBe('public');
    expect(assertSafeIdentifier(' _x$1 ')).toBe('_x$1');
  });

  it('rejects values that would inject another server setting', () => {
    for (const value of [
      'public -c application_name=INJECTED',
      'public;DROP SCHEMA other',
      'public"',
      "public'",
      'a.b',
      '',
      '9lives',
    ]) {
      expect(() => assertSafeIdentifier(value)).toThrowError(
        expect.objectContaining({ code: 'INVALID_INPUT', status: 400 }),
      );
    }
  });
});

describe('assertUniqueColumnNames', () => {
  it('passes distinct names through', () => {
    expect(() =>
      assertUniqueColumnNames([{ name: 'a_id' }, { name: 'b_id' }]),
    ).not.toThrow();
  });

  it('rejects duplicates with an aliasing hint', () => {
    expect(() => assertUniqueColumnNames([{ name: 'id' }, { name: 'id' }])).toThrowError(
      expect.objectContaining({ code: 'AMBIGUOUS_COLUMNS', status: 400 }),
    );
  });
});

describe('parseQualifiedName', () => {
  it('splits a namespace prefix', () => {
    expect(parseQualifiedName('public.orders')).toEqual({ namespace: 'public', name: 'orders' });
  });

  it('falls back to the provided namespace', () => {
    expect(parseQualifiedName('orders', 'dbo')).toEqual({ namespace: 'dbo', name: 'orders' });
  });

  it('returns an empty namespace when none is known', () => {
    expect(parseQualifiedName('orders')).toEqual({ namespace: '', name: 'orders' });
  });

  it('rejects empty names and too many parts', () => {
    for (const input of ['', '   ', 'a.b.c']) {
      expect(() => parseQualifiedName(input)).toThrowError(
        expect.objectContaining({ code: 'INVALID_INPUT', status: 400 }),
      );
    }
  });
});

describe('rowsToObjectNames', () => {
  it('keeps namespace and name, skipping malformed rows', () => {
    expect(
      rowsToObjectNames([
        { namespace: 'demo', name: 'orders' },
        { namespace: 'public', name: ' items ' },
        { name: '' },
        { namespace: 'x' },
        null,
      ]),
    ).toEqual([
      { namespace: 'demo', name: 'orders' },
      { namespace: 'public', name: 'items' },
    ]);
    expect(rowsToObjectNames(undefined)).toEqual([]);
    expect(rowsToObjectNames('nope')).toEqual([]);
  });
});

describe('rowsToTableColumns', () => {
  it('reads mysql metadata', () => {
    expect(
      rowsToTableColumns(
        [
          { name: 'id', type: 'int', columnKey: 'PRI', nullable: 'NO' },
          { name: 'note', type: 'varchar', columnKey: '', nullable: 'YES' },
        ],
        'mysql',
      ),
    ).toEqual([
      { name: 'id', type: 'int', primary: true, nullable: false },
      { name: 'note', type: 'varchar', primary: false, nullable: true },
    ]);
  });

  it('derives clickhouse nullability from the type', () => {
    expect(
      rowsToTableColumns(
        [
          { name: 'id', type: 'UInt64', columnKey: 1 },
          { name: 'note', type: 'Nullable(String)', columnKey: 0 },
        ],
        'clickhouse',
      ),
    ).toEqual([
      { name: 'id', type: 'UInt64', primary: true, nullable: false },
      { name: 'note', type: 'Nullable(String)', primary: false, nullable: true },
    ]);
  });

  it('reads postgresql metadata', () => {
    expect(
      rowsToTableColumns(
        [{ name: 'id', type: 'integer', columnKey: '', nullable: 'NO' }],
        'postgresql',
      ),
    ).toEqual([{ name: 'id', type: 'integer', primary: false, nullable: false }]);
  });
});

describe('toQueryResult', () => {
  it('reports no truncation when the row count fits the limit', () => {
    const rows = [{ a: 1 }, { a: 2 }];
    expect(toQueryResult([{ name: 'a', type: '' }], rows, 2)).toEqual({
      columns: [{ name: 'a', type: '' }],
      rows,
      rowCount: 2,
      truncated: false,
    });
  });

  it('slices and flags truncation when limit + 1 rows came back', () => {
    const rows = [{ a: 1 }, { a: 2 }, { a: 3 }];
    expect(toQueryResult([{ name: 'a', type: '' }], rows, 2)).toEqual({
      columns: [{ name: 'a', type: '' }],
      rows: [{ a: 1 }, { a: 2 }],
      rowCount: 2,
      truncated: true,
    });
  });

  it('rejects duplicate output columns instead of silently dropping one', () => {
    expect(() =>
      toQueryResult([{ name: 'id', type: '' }, { name: 'id', type: '' }], [{ id: 1 }], 5),
    ).toThrowError(expect.objectContaining({ code: 'AMBIGUOUS_COLUMNS' }));
  });
});

describe('clickhouseParams', () => {
  it('names positional parameters p0, p1, ...', () => {
    expect(clickhouseParams(['demo', 'orders'])).toEqual({
      p0: 'demo',
      p1: 'orders',
    });
  });
});
