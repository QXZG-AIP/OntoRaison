/**
 * Cross-reference integrity rules.
 *
 * Checks that references to classes and relationships resolve to declared
 * entities.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/rules/cross_reference.py
 * (R9, R30, R59). Python's `_collect_declared_names` (and the unused `declared`
 * local in R9) is dead code in the source — omitted.
 */

import type { AolDocument } from '../model.js';
import { Severity, type Finding } from '../report.js';
import { register } from './base.js';

function collectClassNames(doc: AolDocument): Set<string> {
  // Collect all locally-declared class names.
  return new Set(Object.keys(doc.classes));
}

function isQualified(ref: string): boolean {
  // Check if a reference is qualified (contains ':').
  return ref.includes(':');
}

// ── R9: Unqualified references must resolve ──────────────────────────────────

register(
  'R9',
  'Unqualified Term references must resolve within the current module',
  (doc: AolDocument): Finding[] => {
    // Check that all unqualified references resolve to declared entities.
    const findings: Finding[] = [];

    // Check relationship from/to refs
    const classNames = collectClassNames(doc);
    for (const relName of Object.keys(doc.relationships)) {
      const relDef = doc.relationships[relName];
      for (const [endpoint, val] of [
        ['from', relDef.fromClass],
        ['to', relDef.toClass],
      ] as [string, string][]) {
        if (val && !isQualified(val) && !classNames.has(val)) {
          findings.push({
            ruleId: 'R9',
            severity: Severity.ERROR,
            message:
              `Relationship '${relName}' ${endpoint} '${val}' ` +
              `does not resolve to a declared class.`,
            location: relDef.location,
            context: { relationship: relName, ref: val, endpoint },
          });
        }
      }
    }

    return findings;
  },
);

// ── R30: from/to must reference classes ─────────────────────────────────────

register('R30', 'from/to in relationships must reference declared classes', (doc: AolDocument): Finding[] => {
  const findings: Finding[] = [];
  const classNames = collectClassNames(doc);

  for (const relName of Object.keys(doc.relationships)) {
    const relDef = doc.relationships[relName];
    for (const [endpoint, val] of [
      ['from', relDef.fromClass],
      ['to', relDef.toClass],
    ] as [string, string][]) {
      if (val && !isQualified(val) && !classNames.has(val)) {
        findings.push({
          ruleId: 'R30',
          severity: Severity.ERROR,
          message:
            `Relationship '${relName}' ${endpoint} '${val}' ` +
            `does not reference a declared class.`,
          location: relDef.location,
          context: { relationship: relName, ref: val, endpoint },
        });
      }
    }
  }

  return findings;
});

// ── R59: individual type must reference a declared class ────────────────────────

register('R59', 'Individual type must reference a declared class', (doc: AolDocument): Finding[] => {
  const findings: Finding[] = [];
  const classNames = collectClassNames(doc);
  for (const indName of Object.keys(doc.individuals)) {
    const indDef = doc.individuals[indName];
    const val = indDef.typeRef;
    if (val && !isQualified(val) && !classNames.has(val)) {
      findings.push({
        ruleId: 'R59',
        severity: Severity.ERROR,
        message:
          `Individual '${indName}' type '${val}' ` +
          `does not reference a declared class.`,
        location: indDef.location,
        context: { individual: indName, ref: val, field: 'type' },
      });
    }
  }
  return findings;
});
