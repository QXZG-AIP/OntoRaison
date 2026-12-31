import type { FindingDiagnostic } from '@ontology/aol-validator/browser';

export type IssueSeverity = 'error' | 'warning';

export type IssueTargetKind =
  | 'ontology'
  | 'class'
  | 'property'
  | 'function'
  | 'relationship'
  | 'metric'
  | 'standard'
  | 'individual'
  | 'binding';

export type ClassTab =
  | 'basic'
  | 'properties'
  | 'functions'
  | 'metrics'
  | 'relationships'
  | 'binding';

export interface LocatedIssue {
  severity: IssueSeverity;
  targetKind: IssueTargetKind;
  targetName: string;
  ownerClass?: string;
  classTab?: ClassTab;
  message: string;
  ruleId?: string;
  diagnostic?: FindingDiagnostic;
  context?: Record<string, unknown>;
  document?: string;
}

/** Minimal Finding shape from @ontology/aol-validator (avoid importing the Node root). */
export interface FindingLike {
  ruleId: string;
  severity: IssueSeverity | string;
  message: string;
  location?: {
    filePath?: string;
    line?: number;
    column?: number;
    endLine?: number;
    key?: string;
  };
  context?: Record<string, unknown>;
  diagnostic?: FindingDiagnostic;
}
