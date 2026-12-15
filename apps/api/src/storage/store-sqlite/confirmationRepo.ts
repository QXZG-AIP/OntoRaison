import type { DatabaseSync } from 'node:sqlite';
import type {
  ConfirmationInsert,
  ConfirmationPatch,
  ConfirmationRecord,
  ConfirmationRepo,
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
  { field: 'ontologyId', column: 'ontology_id', kind: 'text' },
  { field: 'unitId', column: 'unit_id', kind: 'text' },
  { field: 'anchor', column: 'anchor', kind: 'json' },
  { field: 'statement', column: 'statement', kind: 'text' },
  { field: 'impact', column: 'impact', kind: 'text' },
  { field: 'fingerprint', column: 'fingerprint', kind: 'text' },
  { field: 'status', column: 'status', kind: 'text' },
  { field: 'worth', column: 'worth', kind: 'json' },
  { field: 'userQuote', column: 'user_quote', kind: 'text' },
  { field: 'confirmedAt', column: 'confirmed_at', kind: 'date' },
  { field: 'sourceSession', column: 'source_session', kind: 'text' },
  { field: 'revision', column: 'revision', kind: 'int' },
  { field: 'orphanedAt', column: 'orphaned_at', kind: 'date' },
  { field: 'createdAt', column: 'created_at', kind: 'date' },
  { field: 'updatedAt', column: 'updated_at', kind: 'date' },
];

/** The identity columns are fixed at insert time and never patched. */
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

export function createConfirmationRepo(db: DatabaseSync): ConfirmationRepo {
  return {
    async listByOntology(
      ontologyId: string,
      includeOrphaned = false,
    ): Promise<ConfirmationRecord[]> {
      const filter = includeOrphaned ? '' : ' AND orphaned_at IS NULL';
      const rows = db
        .prepare(
          `SELECT ${SELECT_FULL} FROM ontology_confirmations WHERE ontology_id = ?${filter} ORDER BY unit_id ASC`,
        )
        .all(ontologyId);
      const out: ConfirmationRecord[] = [];
      for (const row of rows) {
        const record = fromColumns<ConfirmationRecord>(COLUMNS, row);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async findById(id: string): Promise<ConfirmationRecord | null> {
      const row = db
        .prepare(`SELECT ${SELECT_FULL} FROM ontology_confirmations WHERE id = ?`)
        .get(id);
      return fromColumns<ConfirmationRecord>(COLUMNS, row);
    },

    async findByUnit(ontologyId: string, unitId: string): Promise<ConfirmationRecord | null> {
      const row = db
        .prepare(
          `SELECT ${SELECT_FULL} FROM ontology_confirmations WHERE ontology_id = ? AND unit_id = ?`,
        )
        .get(ontologyId, unitId);
      return fromColumns<ConfirmationRecord>(COLUMNS, row);
    },

    async insert(record: ConfirmationInsert): Promise<ConfirmationRecord> {
      const now = new Date();
      const { names, values } = toColumns(COLUMNS, {
        ...record,
        createdAt: record.createdAt ?? now,
        updatedAt: record.updatedAt ?? now,
      });
      const sql = `INSERT INTO ontology_confirmations (${names.join(', ')}) VALUES (${names
        .map(() => '?')
        .join(', ')}) RETURNING ${SELECT_FULL}`;
      try {
        const created = fromColumns<ConfirmationRecord>(COLUMNS, db.prepare(sql).get(...values));
        if (!created) {
          throw new Error(`Insert returned no row for ${record.id}.`);
        }
        return created;
      } catch (error) {
        asUniqueViolation(error, 'unitId');
      }
    },

    async update(id: string, patch: ConfirmationPatch): Promise<ConfirmationRecord | null> {
      const { assignments, values } = setClause(patch);
      const row = db
        .prepare(
          `UPDATE ontology_confirmations SET ${assignments} WHERE id = ? RETURNING ${SELECT_FULL}`,
        )
        .get(...values, id);
      return fromColumns<ConfirmationRecord>(COLUMNS, row);
    },

    async orphanMissing(
      ontologyId: string,
      keepUnitIds: string[],
      orphanedAt: Date,
    ): Promise<number> {
      const now = new Date().toISOString();
      const params: SqlValue[] = [orphanedAt.toISOString(), now, ontologyId];
      // An empty keep list means "no unit survived this sync", so every live
      // row is orphaned — the NOT IN clause would instead match nothing.
      const keepClause =
        keepUnitIds.length > 0
          ? ` AND unit_id NOT IN (${keepUnitIds.map(() => '?').join(', ')})`
          : '';
      params.push(...keepUnitIds);
      const result = db
        .prepare(
          `UPDATE ontology_confirmations SET orphaned_at = ?, updated_at = ? WHERE ontology_id = ? AND orphaned_at IS NULL${keepClause}`,
        )
        .run(...params);
      return Number(result.changes);
    },
  };
}
