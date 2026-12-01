import type { DatabaseSync } from 'node:sqlite';
import type { BindingInsert, BindingPatch, BindingRecord, BindingRepo } from '../ports.js';
import {
  asUniqueViolation,
  fromColumns,
  toColumns,
  type ColumnSpec,
  type SqlValue,
} from './rows.js';

const COLUMNS: readonly ColumnSpec[] = [
  { field: 'id', column: 'id', kind: 'text' },
  { field: 'ontologyId', column: 'ontology_id', kind: 'text' },
  { field: 'bindingKey', column: 'binding_key', kind: 'text' },
  { field: 'boundOntology', column: 'bound_ontology', kind: 'text' },
  { field: 'boundOntologyVersion', column: 'bound_ontology_version', kind: 'text' },
  { field: 'description', column: 'description', kind: 'text' },
  { field: 'content', column: 'content', kind: 'text' },
  { field: 'revision', column: 'revision', kind: 'int' },
  { field: 'deletedAt', column: 'deleted_at', kind: 'date' },
  { field: 'createdBy', column: 'created_by', kind: 'text' },
  { field: 'updatedBy', column: 'updated_by', kind: 'text' },
  { field: 'createdAt', column: 'created_at', kind: 'date' },
  { field: 'updatedAt', column: 'updated_at', kind: 'date' },
];

/** Binding revision arithmetic stays in the service, so a patch may carry it. */
const PATCH_COLUMNS = COLUMNS.filter(
  (spec) => spec.field !== 'id' && spec.field !== 'createdAt' && spec.field !== 'updatedAt',
);

const SELECT_FULL = COLUMNS.map((spec) => spec.column).join(', ');
const LIVE = 'WHERE ontology_id = ? AND deleted_at IS NULL';

function setClause(
  patch: Readonly<Record<string, unknown>>,
): { assignments: string; values: SqlValue[] } {
  const { names, values } = toColumns(PATCH_COLUMNS, patch);
  const parts = names.map((name) => `${name} = ?`);
  parts.push('updated_at = ?');
  values.push(new Date().toISOString());
  return { assignments: parts.join(', '), values };
}

export function createBindingRepo(db: DatabaseSync): BindingRepo {
  return {
    async list(ontologyId: string): Promise<BindingRecord[]> {
      const rows = db
        .prepare(
          `SELECT ${SELECT_FULL} FROM ontology_bindings ${LIVE} ORDER BY created_at ASC`,
        )
        .all(ontologyId);
      const out: BindingRecord[] = [];
      for (const row of rows) {
        const record = fromColumns<BindingRecord>(COLUMNS, row);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async findById(ontologyId: string, bindingId: string): Promise<BindingRecord | null> {
      const row = db
        .prepare(
          `SELECT ${SELECT_FULL} FROM ontology_bindings WHERE ontology_id = ? AND id = ? AND deleted_at IS NULL`,
        )
        .get(ontologyId, bindingId);
      return fromColumns<BindingRecord>(COLUMNS, row);
    },

    async findClash(
      ontologyId: string,
      bindingKey: string,
      exceptId?: string,
    ): Promise<{ id: string } | null> {
      const filter = exceptId === undefined ? '' : ' AND id <> ?';
      const params: SqlValue[] =
        exceptId === undefined ? [ontologyId, bindingKey] : [ontologyId, bindingKey, exceptId];
      const row = db
        .prepare(
          `SELECT id FROM ontology_bindings WHERE ontology_id = ? AND binding_key = ? AND deleted_at IS NULL${filter}`,
        )
        .get(...params);
      return row ? { id: String(row.id) } : null;
    },

    async insert(record: BindingInsert): Promise<BindingRecord> {
      const now = new Date();
      const { names, values } = toColumns(COLUMNS, {
        ...record,
        createdAt: record.createdAt ?? now,
        updatedAt: record.updatedAt ?? now,
      });
      const sql = `INSERT INTO ontology_bindings (${names.join(', ')}) VALUES (${names
        .map(() => '?')
        .join(', ')}) RETURNING ${SELECT_FULL}`;
      try {
        const created = fromColumns<BindingRecord>(COLUMNS, db.prepare(sql).get(...values));
        if (!created) {
          throw new Error(`Insert returned no row for ${record.id}.`);
        }
        return created;
      } catch (error) {
        asUniqueViolation(error, 'ontologyId+bindingKey');
      }
    },

    async update(bindingId: string, patch: BindingPatch): Promise<BindingRecord | null> {
      const { assignments, values } = setClause(patch);
      const row = db
        .prepare(
          `UPDATE ontology_bindings SET ${assignments} WHERE id = ? RETURNING ${SELECT_FULL}`,
        )
        .get(...values, bindingId);
      return fromColumns<BindingRecord>(COLUMNS, row);
    },

    async updateIfRevision(
      bindingId: string,
      expectedRevision: number,
      patch: BindingPatch,
    ): Promise<BindingRecord | null> {
      const { assignments, values } = setClause(patch);
      const row = db
        .prepare(
          `UPDATE ontology_bindings SET ${assignments} WHERE id = ? AND revision = ? RETURNING ${SELECT_FULL}`,
        )
        .get(...values, bindingId, expectedRevision);
      return fromColumns<BindingRecord>(COLUMNS, row);
    },

    async softDelete(bindingId: string, deletedAt: Date): Promise<boolean> {
      const result = db
        .prepare('UPDATE ontology_bindings SET deleted_at = ?, updated_at = ? WHERE id = ?')
        .run(deletedAt.toISOString(), new Date().toISOString(), bindingId);
      return Number(result.changes) > 0;
    },
  };
}
