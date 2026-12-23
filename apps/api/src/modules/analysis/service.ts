import { randomBytes } from 'node:crypto';
import type {
  AnalysisDelta,
  AnalysisResultSummary,
  TAnalysisDetail,
  TAnalysisListItem,
  TAnalysisListResponse,
  TAnalysisResponse,
  TAnalysisRerunResponse,
} from '@ontology/shared';
import { checkReadonlySql } from '@ontology/shared';
import { StorageNotInitializedError } from '../../storage/errors.js';
import { getStore } from '../../storage/index.js';
import type { AnalysisInsert, AnalysisRecord, Storage } from '../../storage/ports.js';
import {
  executeDatasourceQuery,
  loadDatasourceConfigByIdStrict,
  listDatasources,
} from '../datasource/service.js';
import { getOntologyDocument, OntologyDocumentError } from '../ontology/documentService.js';
import { getHeadOntologyVersion, getOntologyVersion } from '../ontology/versionService.js';

export const ANALYSIS_MAX_SQL = 20;
export const ANALYSIS_SAMPLE_ROWS = 20;

export type AnalysisErrorCode =
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'READ_ONLY_VIOLATION'
  | 'DATASOURCE_NOT_FOUND'
  | 'INTERNAL_ERROR';

export class AnalysisError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: AnalysisErrorCode,
  ) {
    super(message);
    this.name = 'AnalysisError';
  }
}

/** Replaces the old model-registry guard so the REST error body stays identical. */
function requireStore(): Storage {
  try {
    return getStore();
  } catch (error) {
    if (error instanceof StorageNotInitializedError) {
      throw new AnalysisError(
        'Analysis model is not registered. Ensure createModels() ran at startup.',
        500,
        'INTERNAL_ERROR',
      );
    }
    throw error;
  }
}

/** Guards one analysis input for storage: only read-only statements are archived. */
function normalizeSql(input: unknown): string[] {
  if (!Array.isArray(input)) {
    throw new AnalysisError('sql must be an array of statements.', 400, 'INVALID_INPUT');
  }
  const statements = input
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item !== '');
  if (statements.length === 0) {
    throw new AnalysisError('At least one SQL statement is required.', 400, 'INVALID_INPUT');
  }
  if (statements.length > ANALYSIS_MAX_SQL) {
    throw new AnalysisError(
      `At most ${ANALYSIS_MAX_SQL} statements can be archived; got ${statements.length}.`,
      400,
      'INVALID_INPUT',
    );
  }
  for (const statement of statements) {
    const verdict = checkReadonlySql(statement);
    if (!verdict.ok) {
      throw new AnalysisError(verdict.reason, 400, 'READ_ONLY_VIOLATION');
    }
  }
  return statements;
}

/**
 * Clamps a caller-supplied summary to the same shape the service computes, so a
 * huge or malformed body cannot inflate `result_json`: at most
 * {@link ANALYSIS_SAMPLE_ROWS} rows per statement, string cells only sized by
 * their JSON, and never more statements than were archived.
 */
function normalizeAnalysisResult(
  input: unknown,
  statementCount: number,
): AnalysisResultSummary {
  const raw = (typeof input === 'object' && input !== null ? input : {}) as {
    statements?: unknown;
  };
  const list = Array.isArray(raw.statements) ? raw.statements : [];
  const statements = list.slice(0, Math.max(statementCount, 0)).map((entry) => {
    const item = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
    const sql = typeof item.sql === 'string' ? item.sql : '';
    const rowCount = Number.isFinite(Number(item.rowCount)) ? Number(item.rowCount) : 0;
    const columns = Array.isArray(item.columns)
      ? item.columns.filter((column): column is string => typeof column === 'string').slice(0, 100)
      : [];
    const sample = Array.isArray(item.sample)
      ? item.sample.slice(0, ANALYSIS_SAMPLE_ROWS).map((row) =>
          typeof row === 'object' && row !== null ? summarizeRow(row as Record<string, unknown>) : {},
        )
      : [];
    const truncated = item.truncated === true || rowCount > sample.length;
    return { sql, rowCount, columns, sample, ...(truncated ? { truncated: true } : {}) };
  });
  return { statements };
}

function summarizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = typeof value === 'bigint' ? value.toString() : value;
  }
  return out;
}

async function summarizeExecution(
  datasourceName: string,
  statements: string[],
): Promise<AnalysisResultSummary> {
  const registered = await listDatasources();
  const found = registered.find((item) => item.name === datasourceName);
  if (!found) {
    throw new AnalysisError(
      `Datasource "${datasourceName}" was not found.`,
      404,
      'DATASOURCE_NOT_FOUND',
    );
  }
  // Strict load: encrypted credentials must decrypt, or the re-run fails loudly.
  await loadDatasourceConfigByIdStrict(found.id);
  const out: AnalysisResultSummary = { statements: [] };
  for (const sql of statements) {
    const verdict = checkReadonlySql(sql);
    if (!verdict.ok) {
      throw new AnalysisError(verdict.reason, 400, 'READ_ONLY_VIOLATION');
    }
    const resultSet = await executeDatasourceQuery(found.id, { sql, limit: ANALYSIS_SAMPLE_ROWS + 1 });
    out.statements.push({
      sql,
      rowCount: resultSet.rowCount,
      columns: resultSet.columns.map((column) => column.name),
      sample: resultSet.rows.slice(0, ANALYSIS_SAMPLE_ROWS).map(summarizeRow),
      ...(resultSet.truncated || resultSet.rowCount > ANALYSIS_SAMPLE_ROWS ? { truncated: true } : {}),
    });
  }

  return out;
}

function toItem(record: AnalysisRecord): TAnalysisListItem {
  return {
    id: record.id,
    ontologyId: record.ontologyId,
    title: record.title,
    question: record.question,
    ontologyVersionNumber: record.ontologyVersionNumber,
    bindingId: record.bindingId ?? null,
    datasourceName: record.datasourceName,
    statementCount: record.sql.length,
    createdBy: record.createdBy,
    createdAt: (record.createdAt ?? new Date()).toISOString(),
  };
}

function toDetail(record: AnalysisRecord): TAnalysisDetail {
  return {
    ...toItem(record),
    sql: record.sql,
    result: record.result,
  };
}

async function requireOntology(ontologyId: string) {
  try {
    return await getOntologyDocument(ontologyId);
  } catch (error) {
    if (error instanceof OntologyDocumentError && error.code === 'NOT_FOUND') {
      throw new AnalysisError('Ontology not found.', 404, 'NOT_FOUND');
    }
    throw error;
  }
}

export async function listAnalyses(ontologyId: string, opts?: { search?: string }): Promise<TAnalysisListResponse> {
  await requireOntology(ontologyId);
  const records = await requireStore().analyses.listByOntology(ontologyId, opts);
  return { analyses: records.map(toItem) };
}

export async function getAnalysis(ontologyId: string, analysisId: string): Promise<TAnalysisResponse> {
  await requireOntology(ontologyId);
  const record = await requireStore().analyses.findById(ontologyId, analysisId);
  if (!record) {
    throw new AnalysisError('Analysis not found.', 404, 'NOT_FOUND');
  }
  return { analysis: toDetail(record) };
}

export type CreateAnalysisInput = {
  ontologyId: string;
  title: string;
  question?: string;
  ontologyVersionNumber?: number;
  bindingId?: string | null;
  datasourceName: string;
  sql: unknown;
  result?: AnalysisResultSummary;
  actorId?: string;
};

export async function createAnalysis(input: CreateAnalysisInput): Promise<TAnalysisResponse> {
  const ontology = await requireOntology(input.ontologyId);
  const title = input.title.trim();
  if (!title) {
    throw new AnalysisError('title is required.', 400, 'INVALID_INPUT');
  }
  const statements = normalizeSql(input.sql);
  // Explicit number first; otherwise the version the ontology pins for agents
  // (apply), and only then the newest saved one. Analysis reads the latest
  // snapshot by default, exactly like the virtual-ABox path does.
  const versionNumber =
    input.ontologyVersionNumber ??
    ontology.appliedVersionNumber ??
    (await getHeadOntologyVersion(ontology.id))?.versionNumber ??
    null;
  if (versionNumber == null) {
    throw new AnalysisError(
      'No saved version exists yet; save the ontology before archiving an analysis.',
      400,
      'INVALID_INPUT',
    );
  }
  const version = await getOntologyVersion(ontology.id, versionNumber);
  if (!version) {
    throw new AnalysisError(`Ontology version ${versionNumber} not found.`, 404, 'NOT_FOUND');
  }

  // A provided summary is clamped to the same shape the service computes (the
  // conversation already ran it); an omitted one is computed now so the archive
  // always has a comparable baseline.
  const result = input.result === undefined
    ? await summarizeExecution(input.datasourceName, statements)
    : normalizeAnalysisResult(input.result, statements.length);
  if (result.statements.length !== statements.length) {
    throw new AnalysisError('The result must include a summary for every SQL statement.', 400, 'INVALID_INPUT');
  }

  const record: AnalysisInsert = {
    id: `an_${randomBytes(8).toString('hex')}`,
    ontologyId: ontology.id,
    title,
    question: input.question?.trim() ?? '',
    ontologyVersionNumber: versionNumber,
    bindingId: input.bindingId ?? null,
    datasourceName: input.datasourceName,
    sql: statements,
    result,
    createdBy: input.actorId,
    deletedAt: null,
  };
  try {
    const created = await requireStore().analyses.insert(record);
    return { analysis: toDetail(created) };
  } catch (error) {
    if (error instanceof Error && error.name === 'UniqueViolationError') {
      throw new AnalysisError(
        `An analysis titled "${title}" already exists for this ontology.`,
        409,
        'INVALID_INPUT',
      );
    }
    throw error;
  }
}

function deltaFor(current: AnalysisResultSummary, previous: AnalysisResultSummary): AnalysisDelta[] {
  const deltas: AnalysisDelta[] = [];
  const count = Math.max(current.statements.length, previous.statements.length);
  for (let index = 0; index < count; index += 1) {
    const now = current.statements[index];
    const before = previous.statements[index];
    const changedCells: string[] = [];
    const columnChanges: string[] = [];
    if (now && before) {
      // Column set can drift under SELECT * when the underlying table changes.
      // Report it explicitly; iterating now.columns alone would hide removed columns.
      const nowCols = new Set(now.columns);
      const beforeCols = new Set(before.columns);
      for (const col of now.columns) {
        if (!beforeCols.has(col)) columnChanges.push(`+ ${col}`);
      }
      for (const col of before.columns) {
        if (!nowCols.has(col)) columnChanges.push(`- ${col}`);
      }
      const rows = Math.min(now.sample.length, before.sample.length);
      for (let row = 0; row < rows; row += 1) {
        for (const column of now.columns) {
          const after = now.sample[row]?.[column];
          const was = before.sample[row]?.[column];
          if (JSON.stringify(after) !== JSON.stringify(was)) {
            changedCells.push(
              `row ${row + 1} ${column}: ${JSON.stringify(was)} -> ${JSON.stringify(after)}`,
            );
          }
        }
      }
    }
    const rowCountDelta = !before || !now || [before, now].some((s) => s.truncated || s.rowCount > s.sample.length)
      ? 0 : now.rowCount - before.rowCount;
    if (rowCountDelta !== 0 || changedCells.length > 0 || columnChanges.length > 0 || !now || !before) {
      deltas.push({
        index,
        rowCountDelta,
        changedCells,
        ...(columnChanges.length > 0 ? { columnChanges } : {}),
      });
    }
  }
  return deltas;
}

export async function rerunAnalysis(
  ontologyId: string,
  analysisId: string,
): Promise<TAnalysisRerunResponse> {
  const ontology = await requireOntology(ontologyId);
  const record = await requireStore().analyses.findById(ontologyId, analysisId);
  if (!record) {
    throw new AnalysisError('Analysis not found.', 404, 'NOT_FOUND');
  }
  const current = await summarizeExecution(record.datasourceName, record.sql);
  const head = await getHeadOntologyVersion(ontology.id);
  const currentOntologyVersionNumber = head?.versionNumber ?? null;
  const ontologyVersionChanged = currentOntologyVersionNumber !== null &&
    currentOntologyVersionNumber !== record.ontologyVersionNumber;
  const comparisonComplete = current.statements.length === record.result.statements.length &&
    [...current.statements, ...record.result.statements].every((statement) => statement.truncated !== true && statement.rowCount <= statement.sample.length);
  return {
    current,
    previous: record.result,
    delta: deltaFor(current, record.result),
    comparisonComplete,
    archivedOntologyVersionNumber: record.ontologyVersionNumber,
    currentOntologyVersionNumber,
    ontologyVersionChanged,
  };
}

export async function deleteAnalysis(ontologyId: string, analysisId: string): Promise<{ deleted: true }> {
  await requireOntology(ontologyId);
  const removed = await requireStore().analyses.softDelete(ontologyId, analysisId, new Date());
  if (!removed) {
    throw new AnalysisError('Analysis not found.', 404, 'NOT_FOUND');
  }
  return { deleted: true };
}