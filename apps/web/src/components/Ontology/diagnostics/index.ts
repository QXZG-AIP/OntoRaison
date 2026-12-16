export type {
  ClassTab,
  FindingLike,
  IssueSeverity,
  IssueTargetKind,
  LocatedIssue,
} from './types';
export { locateFinding, locateFindings } from './locate';
export {
  CLASS_TAB_PRIORITY,
  buildDiagnosticsIndex,
  isInlineClassTabIssue,
  type DiagnosticsIndex,
} from './indexIssues';
export { runOntologyDiagnostics, type OntologyDiagnosticsResult } from './run';
export {
  HEALTH_DOMAIN_FIX_KEYS,
  HEALTH_DOMAIN_LABELS,
  HEALTH_DOMAIN_MESSAGE_KEYS,
  runOntologyHealthCheck,
  type HealthDomain,
  type HealthItem,
  type HealthReport,
} from './health';
export {
  activateDiagnosticsFromContent,
  createDiagnosticsSession,
  dismissDiagnosticsBanner,
  recomputeDiagnostics,
  resetDiagnostics,
  type DiagnosticsSession,
} from './session';
export {
  DIAGNOSTIC_ERROR_STROKE,
  DIAGNOSTIC_WARNING_STROKE,
  diagHaloAttrs,
  diagnosticStroke,
} from './style';
