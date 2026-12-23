import { DatabaseSync } from 'node:sqlite';

/**
 * CSV → SQLite import, shared by the API upload endpoint and the `aol-db import`
 * CLI. Pure functions only: the caller owns the file, the directory and the
 * registration.
 *
 * The generated database is a read-only datasource in the platform's eyes — the
 * existing SQLite datasource path rules (`resolveSqliteDatasourcePath`) enforce
 * where the file may live.
 *
 * Node-only module: `node:sqlite` does not exist in the browser bundle, so the
 * web build must not import this file (parseCsvImport lives here too because
 * the CLI and API share one plan shape; the editor never needs it).
 */

export const CSV_IMPORT_MAX_BYTES = 20 * 1024 * 1024;
export const CSV_IMPORT_MAX_COLUMNS = 200;
export const CSV_IMPORT_MAX_ROWS = 200_000;

export type CsvImportInput = {
  /** File name; the stem becomes the table name. */
  fileName: string;
  content: string;
};

export type CsvImportPlan = {
  table: string;
  columns: { name: string; type: 'TEXT' | 'INTEGER' | 'REAL' }[];
  rows: string[][];
  /** Rows skipped because their column count differs from the header. */
  skippedRows: number;
};

export class CsvImportError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'CsvImportError';
  }
}

/** Sanitizes a file stem into a SQLite-safe table name. */
export function csvTableName(fileName: string): string {
  const stem = fileName.replace(/\.[a-zA-Z0-9]+$/, '').trim();
  const name = stem.replace(/[^A-Za-z0-9_\u4e00-\u9fff]+/g, '_').replace(/^_+|_+$/g, '');
  return name || 'imported_data';
}

/** Splits one CSV line honouring double quotes and escaped quotes (""). */
export function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (inQuotes) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      fields.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields;
}

/** True when the text looks numeric in the CSV sense (thousand separators allowed). */
function isNumericCell(cell: string): 'integer' | 'real' | null {
  const value = cell.trim();
  if (value === '' || /^-?0\d/.test(value)) return null;
  if (/^-?\d+$/.test(value)) return 'integer';
  if (/^-?\d*\.\d+$/.test(value)) return 'real';
  // "1,234.5" keeps its separators in storage — stripping them here would
  // silently change the value the user exported — so such a cell is TEXT.
  return null;
}

/**
 * Parses CSV text into a table plan. Empty cells do not affect inference.
 * Text columns preserve identifiers with leading zeroes as exported.
 */
export function parseCsvImport(input: CsvImportInput): CsvImportPlan {
  if (Buffer.byteLength(input.content, 'utf8') > CSV_IMPORT_MAX_BYTES) {
    throw new CsvImportError(
      `CSV content exceeds the ${Math.round(CSV_IMPORT_MAX_BYTES / 1024 / 1024)} MiB limit.`,
      413,
      'CSV_TOO_LARGE',
    );
  }
  const text = input.content.replace(/^\uFEFF/, '');
  const lines: string[] = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    if (!quoted && (text[i] === '\n' || text[i] === '\r')) {
      lines.push(text.slice(start, i));
      if (text[i] === '\r' && text[i + 1] === '\n') i++;
      start = i + 1;
    }
  }
  if (quoted) throw new CsvImportError('Unclosed quoted field.', 400, 'CSV_INVALID_QUOTES');
  if (start < text.length) lines.push(text.slice(start));
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  if (lines.length === 0) {
    throw new CsvImportError('The file is empty.', 400, 'CSV_EMPTY');
  }

  const header = splitCsvLine(lines[0]).map((name, index) => name.trim() || `col_${index + 1}`);
  if (header.length === 0) {
    throw new CsvImportError('The file has no header row.', 400, 'CSV_NO_HEADER');
  }
  if (header.length > CSV_IMPORT_MAX_COLUMNS) {
    throw new CsvImportError(
      `The file has ${header.length} columns; the limit is ${CSV_IMPORT_MAX_COLUMNS}.`,
      400,
      'CSV_TOO_MANY_COLUMNS',
    );
  }

  const dataLines = lines.slice(1);
  if (dataLines.length > CSV_IMPORT_MAX_ROWS) {
    throw new CsvImportError(
      `The file has ${dataLines.length} rows; the limit is ${CSV_IMPORT_MAX_ROWS}.`,
      413,
      'CSV_TOO_MANY_ROWS',
    );
  }

  const rows: string[][] = [];
  let skippedRows = 0;
  const kinds = header.map(() => ({ numeric: false, real: false, text: false, formatted: false }));
  for (const line of dataLines) {
    const cells = splitCsvLine(line);
    if (cells.length !== header.length) {
      skippedRows += 1;
      continue;
    }
    rows.push(cells);
    for (let index = 0; index < cells.length; index += 1) {
      if (!cells[index].trim()) continue;
      const value = cells[index].trim();
      const kind = isNumericCell(value);
      const column = kinds[index];
      column.numeric ||= kind !== null;
      column.real ||= kind === 'real';
      const formatted = /^-?0\d+$|^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(value);
      column.formatted ||= formatted;
      column.text ||= kind === null && !formatted;
      if (column.text && column.numeric) {
        throw new CsvImportError(
          `Column "${header[index]}" mixes numbers and text. Use one type for the column.`,
          400,
          'CSV_MIXED_TYPE',
        );
      }
    }
  }

  if (rows.length === 0) {
    throw new CsvImportError('The file has no data rows.', 400, 'CSV_NO_DATA');
  }

  const columns = header.map((name, index) => ({
    name,
    // A quoted header may duplicate another; SQLite rejects duplicate columns.
    type: kinds[index].text || kinds[index].formatted ? 'TEXT' as const
      : kinds[index].real ? 'REAL' as const : 'INTEGER' as const,
  }));

  return {
    table: csvTableName(input.fileName),
    columns: dedupeColumns(columns),
    rows,
    skippedRows,
  };
}

/** SQLite rejects duplicate column names; later duplicates get a suffix. */
function dedupeColumns(columns: CsvImportPlan['columns']): CsvImportPlan['columns'] {
  const seen = new Map<string, number>();
  return columns.map((column) => {
    const count = seen.get(column.name) ?? 0;
    seen.set(column.name, count + 1);
    return count === 0 ? column : { ...column, name: `${column.name}_${count + 1}` };
  });
}

/** Identifier quoting for table and column names coming from user files. */
function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function quoteValue(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Writes the plan into a fresh SQLite database file. The caller supplies the
 * path and owns creating the parent directory; the database is created at a
 * temporary path and renamed by the caller so a crash never leaves a
 * half-written datasource behind.
 */
export function writeCsvImport(plan: CsvImportPlan, file: string): { rowCount: number } {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA journal_mode = OFF');
    const columnList = plan.columns.map((column) => `${quoteIdentifier(column.name)} ${column.type}`).join(', ');
    db.exec(`CREATE TABLE ${quoteIdentifier(plan.table)} (${columnList})`);
    const insert = db.prepare(
      `INSERT INTO ${quoteIdentifier(plan.table)} VALUES (${plan.columns.map(() => '?').join(', ')})`,
    );
    db.exec('BEGIN');
    try {
      for (const row of plan.rows) {
        insert.run(...row.map((cell) => cell.trim() ? cell : null));
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { rowCount: plan.rows.length };
  } finally {
    db.close();
  }
}