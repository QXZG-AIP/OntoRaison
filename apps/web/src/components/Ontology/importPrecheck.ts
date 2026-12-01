import { evaluateOntologyGate, pairPrecheck } from './validationGate';
import type { LocatedIssue } from './diagnostics/types';
import type { OntologyBindingTransfer } from './transfer';

export function precheckImport(
  source: string,
  bindings: readonly OntologyBindingTransfer[],
  ontologyPath = '<ontology>',
): { blocked: boolean; issues: LocatedIssue[] } {
  const gate = evaluateOntologyGate(source);
  const issues = (gate.issues ?? []).map((issue) => ({ ...issue, document: ontologyPath }));
  let blocked = gate.blocked;
  for (const binding of bindings) {
    const path = binding.fileName ?? `${binding.bindingKey}.aol.binding.yaml`;
    const report = pairPrecheck(source, binding.content, path);
    blocked ||= !report.ok;
    issues.push(...[...report.errors, ...report.warnings]
      .filter((issue) => issue.located.document === path)
      .map((issue) => ({ ...issue.located, document: path })));
  }
  return { blocked, issues };
}
