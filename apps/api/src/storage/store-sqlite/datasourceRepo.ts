import type { DatabaseSync } from 'node:sqlite';
import type {
  DatasourceInsert,
  DatasourcePatch,
  DatasourceRecord,
  DatasourceRepo,
} from '../ports.js';
import {
  asUniqueViolation,
  fromColumns,
  toColumns,
  type ColumnSpec,
  type SqlValue,
} from './rows.js';

const COLUMNS: readonly ColumnSpec[] = [
  { field: 'id', column: 'id', kind: 'text' },
  { field: 'name', column: 'name', kind: 'text' },
  { field: 'description', column: 'description', kind: 'text' },
  { field: 'dbtype', column: 'dbtype', kind: 'text' },
  { field: 'connection', column: 'connection', kind: 'json' },
  { field: 'status', column: 'status', kind: 'text' },
  { field: 'lastCheckedAt', column: 'last_checked_at', kind: 'date' },
  { field: 'tenantId', column: 'tenant_id', kind: 'text' },
  { field: 'createdAt', column: 'created_at', kind: 'date' },
  { field: 'updatedAt', column: 'updated_at', kind: 'date' },
];

/** `connection` is replaced as a whole object, never merged field by field. */
const PATCH_COLUMNS = COLUMNS.filter(
  (spec) => spec.field !== 'id' && spec.field !== 'createdAt' && spec.field !== 'updatedAt',
);

const SELECT_FULL = COLUMNS.map((spec) => spec.column).join(', ');

function setClause(
  patch: Readonly<Record<string, unknown>>,
): { assignments: string; values: SqlValue[] } {
  const { names, values } = toColumns(PATCH_COLUMNS, patch);
  const parts = names.map((name) => `${name} = ?`);
  parts.push('updated_at = ?');
  values.push(new Date().toISOString());
  return { assignments: parts.join(', '), values };
}

export function createDatasourceRepo(db: DatabaseSync): DatasourceRepo {
  return {
    async listAllIds(): Promise<string[]> {
      // No ORDER BY: mirrors `Model.find({}, { id: 1 })`, and the caller only
      // needs the numeric maximum of the `data-source-NNN` pattern.
      return db
        .prepare('SELECT id FROM datasources')
        .all()
        .map((row) => String(row.id));
    },

    async list(): Promise<DatasourceRecord[]> {
      const rows = db.prepare(`SELECT ${SELECT_FULL} FROM datasources ORDER BY id ASC`).all();
      const out: DatasourceRecord[] = [];
      for (const row of rows) {
        const record = fromColumns<DatasourceRecord>(COLUMNS, row);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async findById(id: string): Promise<DatasourceRecord | null> {
      const row = db.prepare(`SELECT ${SELECT_FULL} FROM datasources WHERE id = ?`).get(id);
      return fromColumns<DatasourceRecord>(COLUMNS, row);
    },

    async findByName(name: string, exceptId?: string): Promise<DatasourceRecord | null> {
      const filter = exceptId === undefined ? '' : ' AND id <> ?';
      const params: SqlValue[] = exceptId === undefined ? [name] : [name, exceptId];
      const row = db
        .prepare(`SELECT ${SELECT_FULL} FROM datasources WHERE name = ?${filter}`)
        .get(...params);
      return fromColumns<DatasourceRecord>(COLUMNS, row);
    },

    async insert(record: DatasourceInsert): Promise<DatasourceRecord> {
      const now = new Date();
      const { names, values } = toColumns(COLUMNS, {
        ...record,
        createdAt: record.createdAt ?? now,
        updatedAt: record.updatedAt ?? now,
      });
      const sql = `INSERT INTO datasources (${names.join(', ')}) VALUES (${names
        .map(() => '?')
        .join(', ')}) RETURNING ${SELECT_FULL}`;
      try {
        const created = fromColumns<DatasourceRecord>(COLUMNS, db.prepare(sql).get(...values));
        if (!created) {
          throw new Error(`Insert returned no row for ${record.id}.`);
        }
        return created;
      } catch (error) {
        asUniqueViolation(error, 'name');
      }
    },

    async update(id: string, patch: DatasourcePatch): Promise<DatasourceRecord | null> {
      const { assignments, values } = setClause(patch);
      const row = db
        .prepare(`UPDATE datasources SET ${assignments} WHERE id = ? RETURNING ${SELECT_FULL}`)
        .get(...values, id);
      return fromColumns<DatasourceRecord>(COLUMNS, row);
    },

    async markTestResult(id: string, status: string, lastCheckedAt: Date): Promise<void> {
      db.prepare('UPDATE datasources SET status = ?, last_checked_at = ?, updated_at = ? WHERE id = ?').run(
        status,
        lastCheckedAt.toISOString(),
        new Date().toISOString(),
        id,
      );
    },

    async remove(id: string): Promise<boolean> {
      const result = db.prepare('DELETE FROM datasources WHERE id = ?').run(id);
      return Number(result.changes) > 0;
    },
  };
}
