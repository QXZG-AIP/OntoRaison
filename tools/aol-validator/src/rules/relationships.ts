/**
 * Relationship constraint rules: min/max bounds on property constraints.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/rules/relationships_.py
 * (R18, R19, R20). Python's `_check_constraint_bounds` helper is dead code
 * in the source (the registered rules inline their checks) — omitted.
 */

import type { AolDocument, PropertyConstraint } from '../model.js';
import { Severity, type Finding } from '../report.js';
import { register } from './base.js';

function* iterAllPropertyConstraints(doc: AolDocument): Generator<PropertyConstraint> {
  // Yield all PropertyConstraint instances in the document.
  for (const cls of Object.values(doc.classes)) {
    for (const pc of Object.values(cls.properties)) {
      yield pc;
    }
  }

  for (const rel of Object.values(doc.relationships)) {
    for (const pc of Object.values(rel.properties)) {
      yield pc;
    }
  }
}

register('R18', 'min must not exceed max', (doc: AolDocument): Finding[] => {
  const findings: Finding[] = [];
  for (const pc of iterAllPropertyConstraints(doc)) {
    if (pc.minVal !== undefined && pc.maxVal !== undefined && pc.minVal > pc.maxVal) {
      findings.push({
        ruleId: 'R18',
        severity: Severity.ERROR,
        message: `min (${pc.minVal}) > max (${pc.maxVal}).`,
        location: pc.location,
        context: { min: pc.minVal, max: pc.maxVal },
      });
    }
  }
  return findings;
});

register('R19', 'minLength must not exceed maxLength', (doc: AolDocument): Finding[] => {
  const findings: Finding[] = [];
  for (const pc of iterAllPropertyConstraints(doc)) {
    if (pc.minLength !== undefined && pc.maxLength !== undefined && pc.minLength > pc.maxLength) {
      findings.push({
        ruleId: 'R19',
        severity: Severity.ERROR,
        message: `minLength (${pc.minLength}) > maxLength (${pc.maxLength}).`,
        location: pc.location,
        context: { minLength: pc.minLength, maxLength: pc.maxLength },
      });
    }
  }
  return findings;
});

register('R20', 'minCount must not exceed maxCount', (doc: AolDocument): Finding[] => {
  const findings: Finding[] = [];
  for (const pc of iterAllPropertyConstraints(doc)) {
    if (pc.minCount !== undefined && pc.maxCount !== undefined && pc.minCount > pc.maxCount) {
      findings.push({
        ruleId: 'R20',
        severity: Severity.ERROR,
        message: `minCount (${pc.minCount}) > maxCount (${pc.maxCount}).`,
        location: pc.location,
        context: { minCount: pc.minCount, maxCount: pc.maxCount },
      });
    }
  }
  return findings;
});
