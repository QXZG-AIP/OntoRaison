import type { DatabaseSync } from 'node:sqlite';
import type {
  VersionInsert,
  VersionMetaRecord,
  VersionRecord,
  VersionRepo,
} from '../ports.js';
import { asUniqueViolation, fromColumns, toColumns, type ColumnSpec } from './rows.js';

const COLUMNS: readonly ColumnSpec[] = [
  { field: 'id', column: 'id', kind: 'text' },
  { field: 'ontologyId', column: 'ontology_id', kind: 'text' },
  { field: 'versionNumber', column: 'version_number', kind: 'int' },
  { field: 'changeDescription', column: 'change_description', kind: 'text' },
  { field: 'publishedVersion', column: 'published_version', kind: 'text' },
  { field: 'content', column: 'content', kind: 'text' },
  { field: 'products', column: 'products', kind: 'json' },
  { field: 'source', column: 'source', kind: 'text' },
  { field: 'bindingSnapshot', column: 'binding_snapshot', kind: 'json' },
  { field: 'createdBy', column: 'created_by', kind: 'text' },
  { field: 'createdAt', column: 'created_at', kind: 'date' },
];

const META_FIELDS = ['versionNumber', 'source', 'createdAt', 'changeDescription', 'publishedVersion', 'content'];
const META_COLUMNS = COLUMNS.filter((spec) => META_FIELDS.includes(spec.field));

const SELECT_FULL = COLUMNS.map((spec) => spec.column).join(', ');
const SELECT_META = META_COLUMNS.map(({ column }) => column === 'content'
  ? 'CASE WHEN published_version IS NULL THEN content END AS content'
  : column).join(', ');

export function createVersionRepo(db: DatabaseSync): VersionRepo {
  return {
    async listMeta(ontologyId: string): Promise<VersionMetaRecord[]> {
      const rows = db
        .prepare(
          `SELECT ${SELECT_META} FROM ontology_versions WHERE ontology_id = ? ORDER BY version_number DESC`,
        )
        .all(ontologyId);
      const out: VersionMetaRecord[] = [];
      for (const row of rows) {
        const record = fromColumns<VersionMetaRecord>(META_COLUMNS, row);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async head(ontologyId: string): Promise<VersionRecord | null> {
      const row = db
        .prepare(
          `SELECT ${SELECT_FULL} FROM ontology_versions WHERE ontology_id = ? ORDER BY version_number DESC LIMIT 1`,
        )
        .get(ontologyId);
      return fromColumns<VersionRecord>(COLUMNS, row);
    },

    async get(ontologyId: string, versionNumber: number): Promise<VersionRecord | null> {
      const row = db
        .prepare(
          `SELECT ${SELECT_FULL} FROM ontology_versions WHERE ontology_id = ? AND version_number = ?`,
        )
        .get(ontologyId, versionNumber);
      return fromColumns<VersionRecord>(COLUMNS, row);
    },

    async maxVersionNumber(ontologyId: string): Promise<number> {
      const row = db
        .prepare('SELECT MAX(version_number) AS max_number FROM ontology_versions WHERE ontology_id = ?')
        .get(ontologyId);
      return row?.max_number == null ? 0 : Number(row.max_number);
    },

    async append(record: VersionInsert): Promise<VersionRecord> {
      const { names, values } = toColumns(COLUMNS, {
        ...record,
        createdAt: record.createdAt ?? new Date(),
      });
      const sql = `INSERT INTO ontology_versions (${names.join(', ')}) VALUES (${names
        .map(() => '?')
        .join(', ')}) RETURNING ${SELECT_FULL}`;
      try {
        const created = fromColumns<VersionRecord>(COLUMNS, db.prepare(sql).get(...values));
        if (!created) {
          throw new Error(`Version append returned no row for ${record.id}.`);
        }
        return created;
      } catch (error) {
        asUniqueViolation(error, 'ontologyId+versionNumber');
      }
    },
  };
}
