import { mkdtemp, readFile, rm, mkdir } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CSV_IMPORT_MAX_BYTES,
  CsvImportError,
  parseCsvImport,
  writeCsvImport,
  csvTableName,
  splitCsvLine,
} from '../src/csvSqlite.js';

const CSV = `订单号,金额,备注
PO-001,"1,234.5",含引号
PO-002,200,普通行
PO-003,99,"带""双引号""的文本"
`;

describe('parseCsvImport', () => {
  it('parses quoted fields, escaped quotes and thousand separators', () => {
    const plan = parseCsvImport({ fileName: '订单导出.csv', content: CSV });
    expect(plan.table).toBe('订单导出');
    expect(plan.columns.map((column) => column.name)).toEqual(['订单号', '金额', '备注']);
    expect(plan.columns.map((column) => column.type)).toEqual(['TEXT', 'TEXT', 'TEXT']);
    expect(plan.rows).toHaveLength(3);
    expect(plan.rows[0]).toEqual(['PO-001', '1,234.5', '含引号']);
    expect(plan.rows[2]).toEqual(['PO-003', '99', '带"双引号"的文本']);
    expect(plan.skippedRows).toBe(0);
  });

  it('counts ragged rows as skipped instead of failing the import', () => {
    const plan = parseCsvImport({
      fileName: 'a.csv',
      content: 'id,name\n1,one\n2\n3,three\n',
    });
    expect(plan.rows).toHaveLength(2);
    expect(plan.skippedRows).toBe(1);
  });

  it('rejects number and text mixtures and files without data rows', () => {
    expect(() => parseCsvImport({ fileName: 'b.csv', content: 'id,mixed\n1,2\n3,x\n' }))
      .toThrow(expect.objectContaining({ code: 'CSV_MIXED_TYPE' }));
    expect(() => parseCsvImport({ fileName: 'b.csv', content: 'id,name\n' }))
      .toThrow(expect.objectContaining({ code: 'CSV_NO_DATA' }));
  });

  it('deduplicates repeated header names', () => {
    const plan = parseCsvImport({ fileName: 'c.csv', content: 'id,id\n1,2\n' });
    expect(plan.columns.map((column) => column.name)).toEqual(['id', 'id_2']);
  });

  it('names the table from the file stem', () => {
    expect(csvTableName('销售 明细 (2026).csv')).toBe('销售_明细_2026');
    expect(csvTableName('no-extension')).toBe('no_extension');
  });

  it('rejects an empty file, oversized content and missing headers explicitly', () => {
    expect(() => parseCsvImport({ fileName: 'e.csv', content: '' })).toThrow(CsvImportError);
    try {
      parseCsvImport({ fileName: 'big.csv', content: 'a'.repeat(CSV_IMPORT_MAX_BYTES + 1) });
      expect.unreachable();
    } catch (error) {
      expect((error as CsvImportError).code).toBe('CSV_TOO_LARGE');
    }
  });
});

describe('writeCsvImport', () => {
  it('writes the parsed plan into a readable SQLite file', async () => {
    const dir = await mkdtemp(path.join(realpathSync(os.tmpdir()), 'onto-csv-'));
    try {
      const plan = parseCsvImport({ fileName: '订单导出.csv', content: CSV });
      const file = path.join(dir, 'orders.sqlite');
      const { rowCount } = writeCsvImport(plan, file);
      expect(rowCount).toBe(3);

      const db = new DatabaseSync(file, { readOnly: true });
      try {
        const tables = db
          .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'")
          .all() as { name: string }[];
        expect(tables.map((row) => row.name)).toEqual(['订单导出']);
        // The kind intersection marks 金额 TEXT because "1,234.5" only becomes
        // numeric after separator stripping, which read-time keeps as text.
        const row = db.prepare('SELECT 订单号, 金额 FROM 订单导出 ORDER BY 订单号 LIMIT 1').get() as {
          订单号: string;
          金额: string;
        };
        expect(row.订单号).toBe('PO-001');
        expect(row.金额).toBe('1,234.5');
      } finally {
        db.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rolls back the whole insert when one row breaks the plan', async () => {
    const dir = await mkdtemp(path.join(realpathSync(os.tmpdir()), 'onto-csv-'));
    try {
      const file = path.join(dir, 'broken.sqlite');
      const plan = parseCsvImport({ fileName: 'd.csv', content: 'id\n1\n' });
      // Corrupt one row so the parameter count mismatches mid-run.
      (plan.rows as string[][]).push(['1', 'extra']);
      expect(() => writeCsvImport(plan, file)).toThrow();
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        const count = (db.prepare(`SELECT count(*) AS n FROM d`).get() as { n: number }).n;
        expect(count).toBe(0);
      } finally {
        db.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});