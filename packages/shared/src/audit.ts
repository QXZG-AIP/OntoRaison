// The wire format is the skill's numeric-audit-bundle. This is the subset
// rendered by the editor, not a second serialized document format.
export interface AuditNode {
  nodeId: string;
  title: string;
  description: string;
  method: string;
  kind: string;
  depth: number;
  score: number;
  scoreReason: string;
  value: { display: string };
  ontologyBasis: { ref: string; title: string; quote: string; source: string }[];
  calculation?: {
    expression: string;
    template: string;
    inputs: { nodeId: string; label: string; value: string }[];
    note?: string;
  };
  dataFetch?: {
    datasourceId: string;
    sqlRef: string;
    params: { key: string; value: string | number; type: string; meaning: string }[];
    rowsRead?: number;
    note?: string;
  };
  refAuditId?: string;
}
export interface NumericAudit {
  auditId: string;
  target: { description: string; value: { display: string }; answerExcerpt: string };
  graph: {
    rootNodeId: string;
    nodes: AuditNode[];
    edges: { from: string; to: string; kind: 'depends_on' | 'related' }[];
  };
  summary: string;
  confidence: {
    score: number;
    max: number;
    percent: number;
    level: string;
    nodeCount: number;
    fullScoreNodes: number;
  };
  caveats: string[];
}
export interface NumericAuditBundle {
  kind: 'numeric-audit-bundle';
  schemaVersion: string;
  generatedAt: string;
  provenance: { title?: string; limitations?: string[] };
  audits: NumericAudit[];
  datasources: { datasourceId: string; name: string; database?: string; type: string }[];
  sqlLibrary: {
    sqlId: string;
    datasourceId: string;
    name: string;
    sql: string;
    sqlTextSource: string;
    sqlTextSourceNote?: string;
  }[];
  coverage: { notAudited: { number?: string; reason?: string }[] };
  consistency: {
    checks: { name: string; passed: boolean; detail: string }[];
    passed: number;
    total: number;
    allPassed: boolean;
  };
  weakSpots: { id: string; severity: string; claim: string; issue: string; suggestion: string }[];
}
export type AuditInput = { answer: string; evidence?: string; target?: string };
export type AuditCapabilities = {
  generate: boolean;
  status: 'community' | 'cached' | 'licensed' | 'expired' | 'invalid' | 'unavailable';
  version?: string;
};
export type AuditSummary = {
  id: string;
  title: string;
  createdAt: string;
  source: 'import' | 'generated' | 'example';
  count: number;
};
export type SavedAudit = AuditSummary & { bundle: NumericAuditBundle };
