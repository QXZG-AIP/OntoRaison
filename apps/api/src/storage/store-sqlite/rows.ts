import { UniqueViolationError } from '../errors.js';

export type ColumnKind = 'text' | 'int' | 'json' | 'date';

/** Every value this driver binds is one of these; SQLite stores no other shape. */
export type SqlValue = string | number | null;

/** One stored column and the record field it maps to. */
export type ColumnSpec = {
  readonly field: string;
  readonly column: string;
  readonly kind: ColumnKind;
};

export type SqlRow = Record<string, unknown>;

/**
 * "Field absent" and "field present with undefined" mean different things: an
 * absent field is skipped so SQLite applies DEFAULT / NULL, while an explicit
 * undefined clears the column. The document API depends on that difference —
 * clearing a datasource description sends `{ description: undefined }` and must
 * actually erase the stored text.
 */
function encodeValue(kind: ColumnKind, value: unknown): SqlValue {
  if (value === null || value === undefined) {
    return null;
  }
  switch (kind) {
    case 'json':
      return JSON.stringify(value);
    case 'date':
      return value instanceof Date ? value.toISOString() : String(value);
    case 'int':
      return Number(value);
    default:
      return String(value);
  }
}

function decodeValue(kind: ColumnKind, raw: unknown): unknown {
  if (raw === null || raw === undefined) {
    // Date columns are typed `Date | null`. Every other nullable column is an
    // optional field and must read back as `undefined`, so the JSON body omits
    // it exactly like the mongo driver's `.lean()` output does.
    return kind === 'date' ? null : undefined;
  }
  switch (kind) {
    case 'json':
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    case 'date':
      return raw instanceof Date ? raw : new Date(String(raw));
    case 'int':
      return Number(raw);
    default:
      return raw;
  }
}

/** Columns and bound values for an INSERT/SET, built from present fields only. */
export function toColumns(
  columns: readonly ColumnSpec[],
  source: Readonly<Record<string, unknown>>,
): { names: string[]; values: SqlValue[] } {
  const names: string[] = [];
  const values: SqlValue[] = [];
  for (const spec of columns) {
    if (!(spec.field in source)) {
      continue;
    }
    names.push(spec.column);
    values.push(encodeValue(spec.kind, source[spec.field]));
  }
  return { names, values };
}

/** Rebuilds a record from a row, decoding only the columns the row selected. */
export function fromColumns<T>(
  columns: readonly ColumnSpec[],
  row: SqlRow | undefined,
): T | null {
  if (!row) {
    return null;
  }
  const record: Record<string, unknown> = {};
  for (const spec of columns) {
    if (!(spec.column in row)) {
      continue;
    }
    const decoded = decodeValue(spec.kind, row[spec.column]);
    if (decoded === undefined) {
      continue;
    }
    record[spec.field] = decoded;
  }
  // The column specs *are* the shape: each field below was decoded from a
  // declared column of the matching kind, so no runtime check can add anything.
  return record as T;
}

const UNIQUE_FAILURE = /UNIQUE constraint failed/i;

/** True when SQLite rejected a unique index. */
export function isSqliteUnique(error: unknown): boolean {
  return error instanceof Error && UNIQUE_FAILURE.test(error.message);
}

/** Rethrow a SQLite collision as the driver-neutral UniqueViolationError. */
export function asUniqueViolation(error: unknown, field: string): never {
  if (error instanceof Error && UNIQUE_FAILURE.test(error.message)) {
    throw new UniqueViolationError(field, error.message);
  }
  throw error;
}
