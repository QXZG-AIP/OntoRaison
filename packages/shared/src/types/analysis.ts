/** 分析存档（Analysis Archive）的类型：一次分析的输入与结果摘要，可重跑对比。 */

/**
 * One stored analysis. `sql` is the verbatim statements that produced the
 * result, `result` the summary numbers — never the full result set, so the
 * platform does not become a data lake. Re-running executes `sql` read-only and
 * compares against `result`.
 */
export interface IAnalysisRecord {
  id: string;
  ontologyId: string;
  title: string;
  question: string;
  /** The saved ontology version the inputs were read against. */
  ontologyVersionNumber: number;
  /** Id of the binding used, when the analysis ran bound. */
  bindingId?: string | null;
  /** Logical datasource name the SQL ran against. */
  datasourceName: string;
  /** Verbatim read-only statements, in execution order. */
  sql: string[];
  /** Result summary: per-statement row numbers and the headline numbers. */
  result: AnalysisResultSummary;
  createdBy?: string;
  deletedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type AnalysisResultSummary = {
  /** One entry per stored statement, in order. */
  statements: {
    sql: string;
    rowCount: number;
    columns: string[];
    /** First rows up to a small cap, enough to compare numbers later. */
    sample: Record<string, unknown>[];
    /** True when the datasource returned more rows than the archive sample cap. */
    truncated?: boolean;
  }[];
};

export interface TAnalysisListItem {
  id: string;
  ontologyId: string;
  title: string;
  question: string;
  ontologyVersionNumber: number;
  bindingId?: string | null;
  datasourceName: string;
  /** Number of stored statements; the bodies stay in the detail response. */
  statementCount: number;
  createdBy?: string;
  createdAt?: string;
}

export interface TAnalysisDetail extends Omit<TAnalysisListItem, 'statementCount'> {
  sql: string[];
  result: AnalysisResultSummary;
}

export interface TAnalysisListResponse {
  analyses: TAnalysisListItem[];
}

export interface TAnalysisResponse {
  analysis: TAnalysisDetail;
}

export interface TCreateAnalysisVariables {
  ontologyId: string;
  title: string;
  question?: string;
  ontologyVersionNumber: number;
  bindingId?: string | null;
  datasourceName: string;
  sql: string[];
  result: AnalysisResultSummary;
}

export interface TAnalysisRerunResponse {
  /** The fresh execution, same shape as the stored summary. */
  current: AnalysisResultSummary;
  /** The stored summary re-read from the archive. */
  previous: AnalysisResultSummary;
  /** Per-statement differences; empty rows means "unchanged" only when comparisonComplete is true. */
  delta: AnalysisDelta[];
  /** False when the archive sample cap prevents a complete value comparison. */
  comparisonComplete?: boolean;
  /** Version used by the archived analysis. */
  archivedOntologyVersionNumber?: number;
  /** Current head version at re-run time; null when no head can be read. */
  currentOntologyVersionNumber?: number | null;
  /** True when the ontology head moved since the archive was created. */
  ontologyVersionChanged?: boolean;
}

export interface AnalysisDelta {
  index: number;
  /** Row-count difference vs the stored summary. */
  rowCountDelta: number;
  /** Cells in the sample whose value moved, as `column: before -> after`. */
  changedCells: string[];
  /** Column-set differences, e.g. `+ new_col` / `- removed_col`. */
  columnChanges?: string[];
}
