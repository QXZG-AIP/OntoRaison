import {
  Severity,
  validatePairContentBrowser,
} from '@ontology/aol-validator/browser';
import { runOntologyDiagnostics } from './diagnostics/run';
import { locateFinding } from './diagnostics/locate';
import type { LocatedIssue } from './diagnostics/types';

/**
 * Single browser-validator pass for this many classes must finish under
 * {@link BROWSER_VALIDATION_BUDGET_MS}. Measured in the web vitest/jsdom job.
 */
export const BROWSER_VALIDATION_BUDGET_MS = 2000;
export const BROWSER_VALIDATION_BUDGET_CLASSES = 40;

export type ValidationTicket = { ontologyId: string | null; epoch: number };

export function createValidationSession() {
  let epoch = 0;
  return {
    current(ontologyId: string | null): ValidationTicket {
      return { ontologyId, epoch };
    },
    invalidate() {
      epoch += 1;
    },
    accept(ticket: ValidationTicket, ontologyId: string | null) {
      return ticket.ontologyId === ontologyId && ticket.epoch === epoch;
    },
  };
}

export type OntologyGate = {
  blocked: boolean;
  errorMessages: string[];
  warningCount: number;
  issues?: LocatedIssue[];
  diagnostics?: ReturnType<typeof runOntologyDiagnostics>;
};

function sameTicket(left: ValidationTicket, right: ValidationTicket): boolean {
  return left.ontologyId === right.ontologyId && left.epoch === right.epoch;
}

/** Local ontology gate. Only error-level findings block writes. */
export function evaluateOntologyGate(content: string): OntologyGate {
  try {
    const diagnostics = runOntologyDiagnostics(content);
    const errorMessages = diagnostics.issues
      .filter((issue) => issue.severity === 'error')
      .map((issue) => issue.message);
    return {
      blocked: diagnostics.errorCount > 0,
      errorMessages,
      warningCount: diagnostics.warningCount,
      issues: diagnostics.issues,
      diagnostics,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Ontology validation failed.';
    const issue = locateFinding({ ruleId: 'VALIDATOR', severity: 'error', message });
    return { blocked: true, errorMessages: [message], warningCount: 0, issues: [issue] };
  }
}

/**
 * Apply a validation only when the ontology id and epoch are still current.
 * A microtask yield lets a save or ontology switch invalidate the ticket first.
 */
export async function runGuardedOntologyGate(
  content: string,
  ticket: ValidationTicket,
  readCurrent: () => ValidationTicket,
): Promise<OntologyGate | null> {
  await Promise.resolve();
  if (!sameTicket(ticket, readCurrent())) {
    return null;
  }
  const gate = evaluateOntologyGate(content);
  if (!sameTicket(ticket, readCurrent())) {
    return null;
  }
  return gate;
}

export type PairIssue = {
  code: string;
  level: 'error' | 'warning';
  path: string;
  message: string;
  located: LocatedIssue;
};

export type PairPrecheck = {
  ok: boolean;
  errors: PairIssue[];
  warnings: PairIssue[];
};

export function assertPairPrecheck(ontologyContent: string, bindingContent: string): void {
  const validation = pairPrecheck(ontologyContent, bindingContent);
  if (!validation.ok) {
    throw new Error(validation.errors.map((item) => item.message).join('\n') || 'Binding validation failed.');
  }
}

/** Browser pair precheck. `ok` is true when the pair has zero errors. */
export function pairPrecheck(
  ontologyContent: string,
  bindingContent: string,
  bindingPath = '<binding>',
  ontologyPath = '<ontology>',
): PairPrecheck {
  try {
    const report = validatePairContentBrowser(ontologyContent, bindingContent, { ontologyPath, bindingPath });
    const issues: PairIssue[] = report.fileReports.flatMap((file) => file.findings.map((finding) => ({
      code: finding.ruleId,
      level: finding.severity === Severity.ERROR ? 'error' : 'warning',
      path: finding.location?.key ?? '',
      message: finding.message,
      located: {
        ...locateFinding(finding),
        document: file.filePath,
        ...(file.filePath === bindingPath ? { targetKind: 'binding' as const } : {}),
      },
    })));
    return {
      ok: report.errorCount === 0,
      errors: issues.filter((issue) => issue.level === 'error'),
      warnings: issues.filter((issue) => issue.level === 'warning'),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Binding validation failed.';
    return {
      ok: false,
      errors: [{
        code: 'VALIDATOR', level: 'error', path: '', message,
        located: { severity: 'error', targetKind: 'binding', targetName: '', message, ruleId: 'VALIDATOR', context: {}, document: bindingPath },
      }],
      warnings: [],
    };
  }
}
