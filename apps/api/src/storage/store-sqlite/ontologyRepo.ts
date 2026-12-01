import type { DatabaseSync } from 'node:sqlite';
import type {
  OntologyInsert,
  OntologyListRecord,
  OntologyPatch,
  OntologyRecord,
  OntologyRepo,
} from '../ports.js';
import { asUniqueViolation, fromColumns, toColumns, type ColumnSpec, type SqlValue } from './rows.js';

const COLUMNS: readonly ColumnSpec[] = [
  { field: 'id', column: 'id', kind: 'text' },
  { field: 'slug', column: 'slug', kind: 'text' },
  { field: 'displayName', column: 'display_name', kind: 'text' },
  { field: 'ontologyKey', column: 'ontology_key', kind: 'text' },
  { field: 'version', column: 'version', kind: 'text' },
  { field: 'description', column: 'description', kind: 'text' },
  { field: 'content', column: 'content', kind: 'text' },
  { field: 'contentBytes', column: 'content_bytes', kind: 'int' },
  { field: 'revision', column: 'revision', kind: 'int' },
  { field: 'appliedVersionNumber', column: 'applied_version_number', kind: 'int' },
  { field: 'stats', column: 'stats', kind: 'json' },
  { field: 'source', column: 'source', kind: 'text' },
  { field: 'products', column: 'products', kind: 'json' },
  { field: 'deletedAt', column: 'deleted_at', kind: 'date' },
  { field: 'createdBy', column: 'created_by', kind: 'text' },
  { field: 'updatedBy', column: 'updated_by', kind: 'text' },
  { field: 'tenantId', column: 'tenant_id', kind: 'text' },
  { field: 'createdAt', column: 'created_at', kind: 'date' },
  { field: 'updatedAt', column: 'updated_at', kind: 'date' },
];

/** List rows never select `content`: the workspace list stays cheap (M8). */
const LIST_COLUMNS = COLUMNS.filter((spec) => spec.field !== 'content');
const PATCH_COLUMNS = COLUMNS.filter(
  (spec) => spec.field !== 'id' && spec.field !== 'createdAt' && spec.field !== 'updatedAt',
);
/** `casUpdate` owns the revision column, so a patch cannot set it. */
const CAS_COLUMNS = PATCH_COLUMNS.filter((spec) => spec.field !== 'revision');

const SELECT_LIST = LIST_COLUMNS.map((spec) => spec.column).join(', ');
const SELECT_FULL = COLUMNS.map((spec) => spec.column).join(', ');

function setClause(
  columns: readonly ColumnSpec[],
  patch: Readonly<Record<string, unknown>>,
): { assignments: string; values: SqlValue[] } {
  const { names, values } = toColumns(columns, patch);
  const parts = names.map((name) => `${name} = ?`);
  parts.push('updated_at = ?');
  values.push(new Date().toISOString());
  return { assignments: parts.join(', '), values };
}

export function createOntologyRepo(db: DatabaseSync): OntologyRepo {
  return {
    async list(): Promise<OntologyListRecord[]> {
      const rows = db
        .prepare(
          `SELECT ${SELECT_LIST} FROM ontologies WHERE deleted_at IS NULL ORDER BY updated_at DESC`,
        )
        .all();
      const out: OntologyListRecord[] = [];
      for (const row of rows) {
        const record = fromColumns<OntologyListRecord>(LIST_COLUMNS, row);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async findById(id: string): Promise<OntologyRecord | null> {
      const row = db
        .prepare(`SELECT ${SELECT_FULL} FROM ontologies WHERE id = ? AND deleted_at IS NULL`)
        .get(id);
      return fromColumns<OntologyRecord>(COLUMNS, row);
    },

    async findBySlug(slug: string): Promise<OntologyRecord | null> {
      const row = db
        .prepare(`SELECT ${SELECT_FULL} FROM ontologies WHERE slug = ? AND deleted_at IS NULL`)
        .get(slug);
      return fromColumns<OntologyRecord>(COLUMNS, row);
    },

    async slugTaken(slug: string): Promise<boolean> {
      const row = db
        .prepare('SELECT 1 AS hit FROM ontologies WHERE slug = ? AND deleted_at IS NULL')
        .get(slug);
      return row !== undefined;
    },

    async displayNameTaken(displayName: string, excludeId?: string): Promise<boolean> {
      const row =
        excludeId === undefined
          ? db
              .prepare(
                'SELECT 1 AS hit FROM ontologies WHERE display_name = ? AND deleted_at IS NULL',
              )
              .get(displayName)
          : db
              .prepare(
                'SELECT 1 AS hit FROM ontologies WHERE display_name = ? AND deleted_at IS NULL AND id <> ?',
              )
              .get(displayName, excludeId);
      return row !== undefined;
    },

    async revisionOf(id: string): Promise<number | null> {
      const row = db
        .prepare('SELECT revision FROM ontologies WHERE id = ? AND deleted_at IS NULL')
        .get(id);
      return row === undefined ? null : Number(row.revision);
    },

    async insert(record: OntologyInsert): Promise<OntologyRecord> {
      const now = new Date();
      const { names, values } = toColumns(COLUMNS, {
        ...record,
        createdAt: record.createdAt ?? now,
        updatedAt: record.updatedAt ?? now,
      });
      const sql = `INSERT INTO ontologies (${names.join(', ')}) VALUES (${names
        .map(() => '?')
        .join(', ')}) RETURNING ${SELECT_FULL}`;
      try {
        const created = fromColumns<OntologyRecord>(COLUMNS, db.prepare(sql).get(...values));
        if (!created) {
          throw new Error(`Insert returned no row for ${record.id}.`);
        }
        return created;
      } catch (error) {
        asUniqueViolation(error, 'slug');
      }
    },

    async casUpdate(
      id: string,
      expectedRevision: number,
      patch: OntologyPatch,
      bumpRevision = true,
    ): Promise<OntologyRecord | null> {
      const { assignments, values } = setClause(CAS_COLUMNS, patch);
      const clause = bumpRevision ? `${assignments}, revision = revision + 1` : assignments;
      const row = db
        .prepare(
          `UPDATE ontologies SET ${clause} WHERE id = ? AND deleted_at IS NULL AND revision = ? RETURNING ${SELECT_FULL}`,
        )
        .get(...values, id, expectedRevision);
      return fromColumns<OntologyRecord>(COLUMNS, row);
    },

    async replace(id: string, patch: OntologyPatch): Promise<OntologyRecord | null> {
      const { assignments, values } = setClause(PATCH_COLUMNS, patch);
      const row = db
        .prepare(
          `UPDATE ontologies SET ${assignments} WHERE id = ? AND deleted_at IS NULL RETURNING ${SELECT_FULL}`,
        )
        .get(...values, id);
      return fromColumns<OntologyRecord>(COLUMNS, row);
    },

    async softDelete(id: string, deletedAt: Date, renamedSlug: string): Promise<boolean> {
      const result = db
        .prepare(
          'UPDATE ontologies SET deleted_at = ?, slug = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
        )
        .run(deletedAt.toISOString(), renamedSlug, new Date().toISOString(), id);
      return Number(result.changes) > 0;
    },
  };
}
