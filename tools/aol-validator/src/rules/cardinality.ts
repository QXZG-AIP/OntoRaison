/**
 * Cardinality semantic rules.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/rules/cardinality.py
 * (R43).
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

register(
  'R43',
  "'required: true' is syntactic sugar for 'minCount: 1' — " +
    'both together may be redundant or contradictory',
  (doc: AolDocument): Finding[] => {
    // Check that `required: true` and `minCount` are used consistently.
    //
    // When both are specified, the effective minimum is `max(minCount, 1)`.
    // If `minCount` is 0 but `required` is true, that is a contradiction
    // (error). If both are specified with `minCount >= 1`, it's a warning
    // about redundancy.
    const findings: Finding[] = [];

    for (const pc of iterAllPropertyConstraints(doc)) {
      if (!pc.required) {
        continue;
      }

      if (pc.minCount !== undefined) {
        if (pc.minCount === 0) {
          // Contradiction: required=true but minCount=0
          findings.push({
            ruleId: 'R43',
            severity: Severity.ERROR,
            message:
              "'required: true' contradicts 'minCount: 0' — " +
              'required means at least 1 value is required.',
            location: pc.location,
            context: { required: true, minCount: 0 },
          });
        } else {
          // Redundant: both say at least 1
          findings.push({
            ruleId: 'R43',
            severity: Severity.WARNING,
            message:
              "'required: true' and 'minCount' are both specified. " +
              'Consider using only one (minCount is preferred).',
            location: pc.location,
            context: { required: true, minCount: pc.minCount },
          });
        }
      }
    }

    return findings;
  },
);
