/**
 * Naming rules: duplicate detection, reserved keyword checks, import conflicts.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/rules/naming.py
 * (R6, R10, R11, R12, R13).
 */

import type { AolDocument, SourceLocation } from '../model.js';
import { Severity, type Finding } from '../report.js';
import { DATATYPE_KEYWORDS } from '../utils.js';
import { register } from './base.js';

register('R6', 'Term names must not be datatype keywords', (doc: AolDocument): Finding[] => {
  // Check that no class, relationship, or individual name is a reserved datatype keyword.
  const findings: Finding[] = [];

  for (const name of Object.keys(doc.classes)) {
    if (DATATYPE_KEYWORDS.has(name)) {
      findings.push({
        ruleId: 'R6',
        severity: Severity.ERROR,
        message: `Class name '${name}' is a reserved datatype keyword.`,
        location: doc.classes[name].location,
        context: { name, section: 'classes' },
      });
    }
  }

  for (const name of Object.keys(doc.relationships)) {
    if (DATATYPE_KEYWORDS.has(name)) {
      findings.push({
        ruleId: 'R6',
        severity: Severity.ERROR,
        message: `Relationship name '${name}' is a reserved datatype keyword.`,
        location: doc.relationships[name].location,
        context: { name, section: 'relationships' },
      });
    }
  }

  for (const name of Object.keys(doc.individuals)) {
    if (DATATYPE_KEYWORDS.has(name)) {
      findings.push({
        ruleId: 'R6',
        severity: Severity.ERROR,
        message: `Individual name '${name}' is a reserved datatype keyword.`,
        location: doc.individuals[name].location,
        context: { name, section: 'individuals' },
      });
    }
  }

  return findings;
});

const SECTION_LABELS: Record<string, string> = {
  classes: 'class',
  relationships: 'relationship',
  metrics: 'metric',
  standards: 'standard',
  individuals: 'individual',
};

register(
  'R10',
  'Cross-section name uniqueness (classes/relationships/metrics/standards/individuals)',
  (doc: AolDocument): Finding[] => {
    // Check that no name is declared in more than one section.
    const findings: Finding[] = [];
    const sections: Record<string, Record<string, { location?: SourceLocation }>> = {
      classes: doc.classes,
      relationships: doc.relationships,
      metrics: doc.metrics,
      standards: doc.standards,
      individuals: doc.individuals,
    };
    const pairs: [string, string][] = [
      ['classes', 'relationships'],
      ['classes', 'metrics'],
      ['classes', 'standards'],
      ['relationships', 'metrics'],
      ['relationships', 'standards'],
      ['metrics', 'standards'],
      ['classes', 'individuals'],
      ['relationships', 'individuals'],
      ['metrics', 'individuals'],
      ['standards', 'individuals'],
    ];

    for (const [first, second] of pairs) {
      const firstNames = new Set(Object.keys(sections[first]));
      const shared = Object.keys(sections[second]).filter((n) => firstNames.has(n));
      for (const name of shared.sort()) {
        findings.push({
          ruleId: 'R10',
          severity: Severity.ERROR,
          message:
            `Name '${name}' is used as both a ${SECTION_LABELS[first]} ` +
            `and a ${SECTION_LABELS[second]}.`,
          location: sections[first][name].location,
          context: { name, sections: [first, second] },
        });
      }
    }

    return findings;
  },
);

register('R11', 'Duplicate import alias detection', (doc: AolDocument): Finding[] => {
  // Detect duplicate `alias` values in the imports array.
  const findings: Finding[] = [];
  const seenAliases = new Map<string, number>();

  doc.imports.forEach((imp, i) => {
    const alias = imp.alias ? imp.alias : imp.module;
    const prevIdx = seenAliases.get(alias);
    if (prevIdx !== undefined) {
      findings.push({
        ruleId: 'R11',
        severity: Severity.ERROR,
        message:
          `Duplicate import alias/module '${alias}' ` +
          `(imports[${i}] conflicts with imports[${prevIdx}]).`,
        location: imp.location,
        context: { alias, indices: [prevIdx, i] },
      });
    } else {
      seenAliases.set(alias, i);
    }
  });

  return findings;
});

register('R12', 'Import alias conflicts with other module names', (doc: AolDocument): Finding[] => {
  // Detect when an import's alias equals another import's module name
  // (when that other import has no explicit alias).
  const findings: Finding[] = [];

  // Collect all effective prefixes: alias if set, else module
  const modulesWithoutAlias = new Set<string>();

  for (const imp of doc.imports) {
    if (!imp.alias) {
      modulesWithoutAlias.add(imp.module);
    }
  }

  doc.imports.forEach((imp, i) => {
    if (imp.alias && modulesWithoutAlias.has(imp.alias)) {
      findings.push({
        ruleId: 'R12',
        severity: Severity.ERROR,
        message:
          `Import alias '${imp.alias}' conflicts with module ` +
          `name '${imp.alias}' (used without alias in another import).`,
        location: imp.location,
        context: { alias: imp.alias, index: i },
      });
    }
  });

  return findings;
});

register('R13', 'Import alias/module must not shadow own ontology name', (doc: AolDocument): Finding[] => {
  // Check that no import's alias or module name equals the current
  // ontology name.
  const findings: Finding[] = [];
  const own = doc.ontology;

  doc.imports.forEach((imp, i) => {
    if (imp.alias === own) {
      findings.push({
        ruleId: 'R13',
        severity: Severity.ERROR,
        message: `Import alias '${imp.alias}' shadows own ontology '${own}'.`,
        location: imp.location,
        context: { alias: imp.alias, index: i },
      });
    }
    if (imp.module === own) {
      findings.push({
        ruleId: 'R13',
        severity: Severity.ERROR,
        message: `Import module '${imp.module}' shadows own ontology '${own}'.`,
        location: imp.location,
        context: { module: imp.module, index: i },
      });
    }
  });

  return findings;
});
