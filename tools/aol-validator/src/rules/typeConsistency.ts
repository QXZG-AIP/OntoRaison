/**
 * Type consistency rules: enum values, array items, type classification.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/rules/type_consistency.py
 * (R21, R22).
 */

import type { AolDocument, PropertyConstraint } from '../model.js';
import { Severity, type Finding } from '../report.js';
import { register } from './base.js';

function* iterAllPropertyConstraints(
  doc: AolDocument,
): Generator<[string, PropertyConstraint]> {
  // Yield (context_name, PropertyConstraint) for all constraints.
  for (const [clsName, clsDef] of Object.entries(doc.classes)) {
    for (const [propName, pc] of Object.entries(clsDef.properties)) {
      yield [`classes.${clsName}.properties.${propName}`, pc];
    }
  }

  for (const [relName, relDef] of Object.entries(doc.relationships)) {
    for (const [propName, pc] of Object.entries(relDef.properties)) {
      yield [`relationships.${relName}.properties.${propName}`, pc];
    }
  }
}

// ── R21: type: enum requires values ──────────────────────────────────────────

register('R21', "type: enum must provide 'values'", (doc: AolDocument): Finding[] => {
  const findings: Finding[] = [];

  for (const [contextPath, pc] of iterAllPropertyConstraints(doc)) {
    if (pc.typeRef === 'enum' && pc.values === undefined) {
      findings.push({
        ruleId: 'R21',
        severity: Severity.ERROR,
        message:
          `Property at '${contextPath}' has type 'enum' ` +
          `but no 'values' list is provided.`,
        location: pc.location,
        context: { path: contextPath },
      });
    }
  }

  return findings;
});

// ── R22: type: array items structure ────────────────────────────────────────

register('R22', 'type: array should specify items schema', (doc: AolDocument): Finding[] => {
  const findings: Finding[] = [];

  for (const [contextPath, pc] of iterAllPropertyConstraints(doc)) {
    if (pc.typeRef !== 'array') {
      continue;
    }

    if (pc.items === undefined) {
      // Array without items is a warning, not an error
      findings.push({
        ruleId: 'R22',
        severity: Severity.WARNING,
        message:
          `Property at '${contextPath}' has type 'array' ` +
          `but no 'items' schema is specified.`,
        location: pc.location,
        context: { path: contextPath },
      });
    }
  }

  return findings;
});
