import { beforeEach, describe, expect, it } from 'vitest';
import {
  QUERY_LOG_CAPACITY,
  readQueryLog,
  recordQuery,
  resetQueryLog,
} from './queryLog.js';

describe('query audit ring', () => {
  beforeEach(() => {
    resetQueryLog();
  });

  it('returns newest first and clips long SQL', () => {
    recordQuery({ datasourceId: 'ds1', datasourceName: 'ecom', sql: 'SELECT 1', rowCount: 1, durationMs: 12 });
    recordQuery({ datasourceId: 'ds1', datasourceName: 'ecom', sql: 'SELECT 2', rowCount: 2, durationMs: 8 });
    const rows = readQueryLog();
    expect(rows).toHaveLength(2);
    expect(rows[0].sql).toBe('SELECT 2');
    expect(rows[1].sql).toBe('SELECT 1');
    expect(rows[0].durationMs).toBe(8);
  });

  it('keeps failures with their error code and no row count', () => {
    recordQuery({
      datasourceId: 'ds1',
      datasourceName: 'ecom',
      sql: 'SELECT ghost',
      rowCount: null,
      durationMs: 40,
      error: 'DRIVER_ERROR no such table',
    });
    const rows = readQueryLog();
    expect(rows[0].rowCount).toBeNull();
    expect(rows[0].error).toContain('DRIVER_ERROR');
  });

  it('filters by datasource id', () => {
    recordQuery({ datasourceId: 'a', datasourceName: 'a', sql: 'SELECT 1', rowCount: 1, durationMs: 1 });
    recordQuery({ datasourceId: 'b', datasourceName: 'b', sql: 'SELECT 2', rowCount: 2, durationMs: 2 });
    expect(readQueryLog('a')).toHaveLength(1);
    expect(readQueryLog('a')[0].datasourceId).toBe('a');
  });

  it('clips long SQL and caps capacity', () => {
    const long = `SELECT ${'x'.repeat(1000)} AS pad`;
    recordQuery({ datasourceId: 'ds', datasourceName: 'n', sql: long, rowCount: 0, durationMs: 0 });
    expect(readQueryLog()[0].sql.length).toBeLessThan(520);

    for (let index = 0; index < QUERY_LOG_CAPACITY + 20; index += 1) {
      recordQuery({ datasourceId: 'ds', datasourceName: 'n', sql: `SELECT ${index}`, rowCount: 0, durationMs: 0 });
    }
    const rows = readQueryLog();
    expect(rows).toHaveLength(QUERY_LOG_CAPACITY);
    // Newest first: the first row is the last recorded statement.
    expect(rows[0].sql).toBe(`SELECT ${QUERY_LOG_CAPACITY + 19}`);
  });
});