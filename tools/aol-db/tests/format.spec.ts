import { describe, expect, it } from 'vitest';
import {
  displayWidth,
  formatColumnLines,
  formatConnectionLines,
  formatObjectLines,
  formatRowsAsTable,
  formatTestResult,
} from '../src/format.js';

describe('formatObjectLines', () => {
  it('qualifies names with a namespace and keeps bare names bare', () => {
    expect(
      formatObjectLines([
        { namespace: 'demo', name: 't' },
        { namespace: '', name: 'v' },
      ]),
    ).toEqual(['demo.t', 'v']);
  });
});

describe('formatColumnLines', () => {
  it('omits absent fragments and pads with single spaces', () => {
    expect(
      formatColumnLines([
        { name: 'id', type: 'Int64', primary: false, nullable: true },
        { name: 'b', type: 'String', primary: false, nullable: false },
        { name: 'c', type: 'UInt8', primary: true, nullable: true },
        { name: 'd', type: 'Int8', primary: true, nullable: false },
      ]),
    ).toEqual([
      'id: Int64',
      'b: String NOT NULL',
      'c: UInt8 (PK)',
      'd: Int8 NOT NULL (PK)',
    ]);
  });

  it('renders an empty type as UNKNOWN', () => {
    expect(
      formatColumnLines([{ name: 'x', type: '', primary: false, nullable: true }]),
    ).toEqual(['x: UNKNOWN']);
  });
});

describe('formatConnectionLines', () => {
  it('renders name, dbtype, status and endpoint with two spaces', () => {
    expect(
      formatConnectionLines([
        {
          id: 'data-source-001',
          name: 'practice_clickhouse',
          dbtype: 'clickhouse',
          status: 'ok',
          updatedAt: '2026-11-13T00:00:00.000Z',
          connection: {
            host: 'clickhouse.example',
            port: '31089',
            database: 'demo',
            password: '******',
          },
        },
      ]),
    ).toEqual(['practice_clickhouse  clickhouse  ok  clickhouse.example:31089/demo']);
  });

  it('skips a missing status and falls back to the database name', () => {
    expect(
      formatConnectionLines([
        {
          id: 'data-source-002',
          name: 'm',
          dbtype: 'mongodb',
          updatedAt: '2026-11-13T00:00:00.000Z',
          connection: { database: 'app', uri: 'mongodb://u:secret@h/app' },
        },
      ]),
    ).toEqual(['m  mongodb  app']);
  });
});

describe('formatTestResult', () => {
  it('renders latency when present and failure messages', () => {
    expect(formatTestResult({ ok: true, message: 'ok', latencyMs: 12 })).toBe('ok (12ms)');
    expect(formatTestResult({ ok: true, message: 'ok' })).toBe('ok');
    expect(formatTestResult({ ok: false, message: 'boom' })).toBe('failed: boom');
  });
});

describe('formatRowsAsTable', () => {
  it('renders only the count for an empty result', () => {
    expect(formatRowsAsTable([{ name: 'x' }], [])).toBe('0 rows');
  });

  it('renders headers, separator, rows with NULL and JSON values, and the count', () => {
    const rendered = formatRowsAsTable(
      [{ name: 'id' }, { name: 'label' }],
      [
        { id: 1, label: 'abc' },
        { id: null, label: { a: 1 } },
      ],
    );

    expect(rendered.split('\n')).toEqual([
      'id    label  ',
      '----  -------',
      '1     abc    ',
      'NULL  {"a":1}',
      '2 rows',
    ]);
  });

  it('uses the singular row label', () => {
    const rendered = formatRowsAsTable([{ name: 'x' }], [{ x: 'a' }]);
    expect(rendered.split('\n')).toEqual(['x', '-', 'a', '1 row']);
  });

  it('aligns rows by display width with CJK cells', () => {
    const rendered = formatRowsAsTable(
      [{ name: '列' }, { name: '值' }],
      [{ 列: '夹爪', 值: 'a' }],
    );
    const lines = rendered.split('\n').slice(0, -1);

    expect(new Set(lines.map(displayWidth)).size).toBe(1);
  });
});

describe('displayWidth', () => {
  it('counts ASCII as 1 and full-width characters as 2', () => {
    expect(displayWidth('abc')).toBe(3);
    expect(displayWidth('夹爪')).toBe(4);
    expect(displayWidth('Ａ')).toBe(2);
    expect(displayWidth('ｱ')).toBe(1);
    expect(displayWidth('')).toBe(0);
  });
});
