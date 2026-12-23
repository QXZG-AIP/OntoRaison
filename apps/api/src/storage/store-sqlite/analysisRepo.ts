import type { DatabaseSync } from 'node:sqlite';
import type {
  AnalysisInsert,
  AnalysisPatch,
  AnalysisRecord,
  AnalysisRepo,
} from '../ports.js';
import {
  asUniqueViolation,
  fromColumns,
  toColumns,
  type ColumnSpec,
} from './rows.js';

const COLUMNS: readonly ColumnSpec[] = [
  { field: 'id', column: 'id', kind: 'text' },
  { field: 'ontologyId', column: 'ontology_id', kind: 'text' },
  { field: 'title', column: 'title', kind: 'text' },
  { field: 'question', column: 'question', kind: 'text' },
  { field: 'ontologyVersionNumber', column: 'ontology_version_number', kind: 'int' },
  { field: 'bindingId', column: 'binding_id', kind: 'text' },
  { field: 'datasourceName', column: 'datasource_name', kind: 'text' },
  { field: 'sql', column: 'sql_json', kind: 'json' },
  { field: 'result', column: 'result_json', kind: 'json' },
  { field: 'createdBy', column: 'created_by', kind: 'text' },
  { field: 'deletedAt', column: 'deleted_at', kind: 'date' },
  { field: 'createdAt', column: 'created_at', kind: 'date' },
  { field: 'updatedAt', column: 'updated_at', kind: 'date' },
];

const PATCH_COLUMNS = COLUMNS.filter(
  (spec) => spec.field !== 'id' && spec.field !== 'ontologyId' && spec.field !== 'createdAt',
);

const SELECT_FULL = COLUMNS.map((spec) => spec.column).join(', ');

export function createAnalysisRepo(db: DatabaseSync): AnalysisRepo {
  return {
    async listByOntology(ontologyId: string, opts?: { search?: string }): Promise<AnalysisRecord[]> {
      const search = opts?.search?.trim();
      let sql = `SELECT ${SELECT_FULL} FROM ontology_analyses
           WHERE ontology_id = ? AND deleted_at IS NULL`;
      const params: (string | number)[] = [ontologyId];
      if (search) {
        sql += ` AND (title LIKE ? ESCAPE '!' OR question LIKE ? ESCAPE '!')`;
        const like = `%${search.replace(/[!%_]/g, '!$&')}%`;
        params.push(like, like);
      }
      sql += ` ORDER BY created_at DESC`;
      const rows = db.prepare(sql).all(...params);
      const out: AnalysisRecord[] = [];
      for (const row of rows) {
        const record = fromColumns<AnalysisRecord>(COLUMNS, row);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async findById(ontologyId: string, analysisId: string): Promise<AnalysisRecord | null> {
      const row = db
        .prepare(
          `SELECT ${SELECT_FULL} FROM ontology_analyses
           WHERE ontology_id = ? AND id = ? AND deleted_at IS NULL`,
        )
        .get(ontologyId, analysisId);
      return fromColumns<AnalysisRecord>(COLUMNS, row);
    },

    async insert(record: AnalysisInsert): Promise<AnalysisRecord> {
      const now = new Date();
      const { names, values } = toColumns(COLUMNS, {
        ...record,
        createdAt: record.createdAt ?? now,
        updatedAt: record.updatedAt ?? now,
      });
      const sql = `INSERT INTO ontology_analyses (${names.join(', ')}) VALUES (${names
        .map(() => '?')
        .join(', ')}) RETURNING ${SELECT_FULL}`;
      try {
        const created = fromColumns<AnalysisRecord>(COLUMNS, db.prepare(sql).get(...values));
        if (!created) {
          throw new Error(`Insert returned no row for ${record.id}.`);
        }
        return created;
      } catch (error) {
        asUniqueViolation(error, 'title');
      }
    },

    async update(
      ontologyId: string,
      analysisId: string,
      patch: AnalysisPatch,
    ): Promise<AnalysisRecord | null> {
      const { names, values } = toColumns(PATCH_COLUMNS, patch);
      const assignments = names.map((name) => `${name} = ?`);
      assignments.push('updated_at = ?');
      values.push(new Date().toISOString());
      const row = db
        .prepare(
          `UPDATE ontology_analyses SET ${assignments.join(', ')}
           WHERE ontology_id = ? AND id = ? AND deleted_at IS NULL RETURNING ${SELECT_FULL}`,
        )
        .get(...values, ontologyId, analysisId);
      return fromColumns<AnalysisRecord>(COLUMNS, row);
    },

    async softDelete(ontologyId: string, analysisId: string, deletedAt: Date): Promise<boolean> {
      const result = db
        .prepare(
          `UPDATE ontology_analyses SET deleted_at = ?, updated_at = ?
           WHERE ontology_id = ? AND id = ? AND deleted_at IS NULL`,
        )
        .run(deletedAt.toISOString(), new Date().toISOString(), ontologyId, analysisId);
      return Number(result.changes) > 0;
    },
  };
}

