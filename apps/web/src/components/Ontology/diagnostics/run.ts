import { validateOntologyContentBrowser } from '@ontology/aol-validator/browser';
import { parseOntology, type OntologyModel } from '../model';
import { buildDiagnosticsIndex, type DiagnosticsIndex } from './indexIssues';
import { locateFindings } from './locate';
import type { LocatedIssue } from './types';

export type OntologyDiagnosticsResult = {
  issues: LocatedIssue[];
  index: DiagnosticsIndex;
  model: OntologyModel;
  /** Error-level findings from the browser validator. Warnings are excluded. */
  errorCount: number;
  warningCount: number;
};

/** Run the browser-safe validator and build a diagnostics index for the UI. */
export function runOntologyDiagnostics(content: string): OntologyDiagnosticsResult {
  const report = validateOntologyContentBrowser(content);
  const issues = locateFindings(report.allFindings);
  const model = parseOntology(content);
  const index = buildDiagnosticsIndex(issues, model);
  return {
    issues,
    index,
    model,
    errorCount: report.errorCount,
    warningCount: report.warningCount,
  };
}
