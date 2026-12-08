/**
 * Binding cross-document rules B1, B27, B2, B4, B7, B11, B12, B13, B29, B31.
 *
 * Port of the remaining cross-document cases of $PY/tests/test_binding.py:
 * TestBindingSemanticRules (B1/B2/B4/B7/valid), TestRelationshipBindingRules
 * (B11/B12/B13/B29/B31/valid), TestBindingIntegration (ERP example + list_rules
 * accounting) and TestB27BoundOntologyVersion (7 cases). TestBindingCLI×3 is
 * Task 10 scope. Messages, severities, contexts and locations are pinned
 * verbatim from cross-engine Python probes (see task-9-report.md).
 *
 * All fixture-driven cases keep the Python driving style `validate(path)` —
 * the file pipeline resolves the bound ontology from disk (Task 9 branch).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAolFile } from '../src/parser.js';
import { loadBindingFile } from '../src/bindingParser.js';
import { Severity, type ValidationReport } from '../src/report.js';
import { getRule, type BindingRuleFn } from '../src/rules/base.js';
import { listRules, validate } from '../src/index.js';
import { fixturesDir } from './helpers.js';

const bindingFixturesDir = `${fixturesDir}/binding`;
const bindingFixturePath = (name: string): string => join(bindingFixturesDir, name);

function findingsFor(report: ValidationReport, ruleId: string, severity?: Severity) {
  return report.allFindings.filter(
    (f) => f.ruleId === ruleId && (severity === undefined || f.severity === severity),
  );
}

// ── TestBindingSemanticRules (cross-document part) ──────────────────────────

describe('binding semantic rules (cross-document)', () => {
  it('B1: boundOntology points to non-existent file', () => {
    const report = validate(bindingFixturePath('err_b1_ontology_not_found.aol.binding.yaml'));
    const errors = findingsFor(report, 'B1', Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0].message).toBe(
      "Cannot find ontology 'nonexistent.ontology' — no matching .aol.yaml/.aol.json " +
        'file found in binding file directory or parent directories.',
    );
    expect(errors[0].context).toEqual({ bound_ontology: 'nonexistent.ontology' });
    expect(errors[0].location?.line).toBe(1);
    expect(errors[0].location?.key).toBe('(root)');
  });

  it('B2: classBindings key not in the ontology', () => {
    const report = validate(bindingFixturePath('err_b2_class_not_in_ontology.aol.binding.yaml'));
    const errors = findingsFor(report, 'B2', Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0].message).toBe(
      "Class 'NonExistentClass' in classBindings is not defined in ontology 'test.binding'.",
    );
    expect(errors[0].context).toEqual({
      class_name: 'NonExistentClass',
      ontology: 'test.binding',
    });
    expect(errors[0].location?.line).toBe(12);
    expect(errors[0].location?.key).toBe('NonExistentClass');
  });

  it('B4: mappings key is not a property of the target class', () => {
    const report = validate(bindingFixturePath('err_b4_mapping_key_not_property.aol.binding.yaml'));
    const errors = findingsFor(report, 'B4', Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0].message).toBe(
      "Mapping key 'nonexistentProperty' is not a property of class 'Person'.",
    );
    expect(errors[0].context).toEqual({
      class_name: 'Person',
      property: 'nonexistentProperty',
    });
    expect(errors[0].location?.line).toBe(12);
    expect(errors[0].location?.key).toBe('Person');
  });

  it('B7: required property absent from mappings produces warning', () => {
    const report = validate(bindingFixturePath('warn_b7_required_not_mapped.aol.binding.yaml'));
    const warnings = findingsFor(report, 'B7', Severity.WARNING);
    expect(warnings.length).toBeGreaterThanOrEqual(1);
    expect(warnings[0].message).toBe(
      "Required data property 'Person.name' is not listed in mappings. " +
        'Its value will be null at instantiation time.',
    );
    expect(warnings[0].context).toEqual({ class_name: 'Person', property: 'name' });
    expect(warnings[0].location?.line).toBe(16);
    expect(warnings[0].location?.key).toBe('Person');
  });

  it('valid binding file produces zero errors', () => {
    const report = validate(bindingFixturePath('valid_basic.aol.binding.yaml'));
    expect(
      report.errorCount,
      `Expected 0 errors, got ${report.errorCount}: ${JSON.stringify(report.allFindings)}`,
    ).toBe(0);
  });
});

// ── TestRelationshipBindingRules (cross-document part) ──────────────────────

describe('relationship binding rules (cross-document)', () => {
  it('B11: relationshipBindings key not in ontology relationships', () => {
    const report = validate(
      bindingFixturePath('err_b11_rel_not_in_ontology.aol.binding.yaml'),
    );
    const errors = findingsFor(report, 'B11', Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0].message).toBe(
      "Relationship 'nonExistentRel' in relationshipBindings is not " +
        "defined in ontology 'test.binding'.",
    );
    expect(errors[0].context).toEqual({
      relationship: 'nonExistentRel',
      ontology: 'test.binding',
    });
    expect(errors[0].location?.line).toBe(22);
    expect(errors[0].location?.key).toBe('nonExistentRel');
  });

  it('B12: source.class does not match relationship from', () => {
    const report = validate(
      bindingFixturePath('err_b12_source_class_mismatch.aol.binding.yaml'),
    );
    const errors = findingsFor(report, 'B12', Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0].message).toBe(
      "source.class 'Person' does not match relationship 'worksFor' from: 'Employee'.",
    );
    expect(errors[0].context).toEqual({
      relationship: 'worksFor',
      source_class: 'Person',
      relationship_from: 'Employee',
    });
    expect(errors[0].location?.line).toBe(23);
    expect(errors[0].location?.key).toBe('source');
  });

  it('B13: target.class does not match relationship to', () => {
    const report = validate(
      bindingFixturePath('err_b13_target_class_mismatch.aol.binding.yaml'),
    );
    const errors = findingsFor(report, 'B13', Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0].message).toBe(
      "target.class 'Person' does not match relationship 'worksFor' to: 'Organization'.",
    );
    expect(errors[0].context).toEqual({
      relationship: 'worksFor',
      target_class: 'Person',
      relationship_to: 'Organization',
    });
    expect(errors[0].location?.line).toBe(21);
    expect(errors[0].location?.key).toBe('target');
  });

  it('B29: props mapping key is not an edge property', () => {
    const report = validate(
      bindingFixturePath('err_b29_props_key_not_edge_property.aol.binding.yaml'),
    );
    const errors = findingsFor(report, 'B29', Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0].message).toBe(
      "props mapping key 'ghost' is not an edge property of relationship 'worksFor'.",
    );
    expect(errors[0].context).toEqual({ relationship: 'worksFor', property: 'ghost' });
  });

  it('B31: required edge property missing from props.mappings warns', () => {
    const report = validate(
      bindingFixturePath('warn_b31_required_edge_prop_unmapped.aol.binding.yaml'),
    );
    const warnings = findingsFor(report, 'B31', Severity.WARNING);
    expect(warnings.length).toBeGreaterThanOrEqual(1);
    expect(warnings[0].message).toBe(
      "Required edge property 'worksFor.role' is not listed in " +
        'props.mappings. The attribute will be absent on instantiated edges.',
    );
    expect(warnings[0].context).toEqual({ relationship: 'worksFor', property: 'role' });
  });

  it('B31: required edge property without a props block also warns', () => {
    const report = validate(bindingFixturePath('warn_b31_no_props.aol.binding.yaml'));
    const warnings = findingsFor(report, 'B31', Severity.WARNING);
    expect(warnings.length).toBeGreaterThanOrEqual(1);
    expect(warnings.some((w) => w.message.includes('worksFor.role'))).toBe(true);
  });

  it('B29: valid props fixtures have no B29 findings', () => {
    // Python TestPropsCrossrefRules.test_valid_props_have_no_b29.
    for (const name of ['valid_props_fk', 'valid_props_bridge']) {
      const report = validate(bindingFixturePath(`${name}.aol.binding.yaml`));
      expect(findingsFor(report, 'B29'), `${name} should not trigger B29`).toEqual([]);
    }
  });

  it('B26 removed: concept-class source endpoint is legal', () => {
    const report = validate(
      bindingFixturePath('valid_b26_concept_source_endpoint.aol.binding.yaml'),
    );
    expect(report.allFindings.filter((f) => f.severity === Severity.ERROR)).toEqual([]);
  });

  it('B26 removed: concept-class target endpoint is legal', () => {
    const report = validate(
      bindingFixturePath('valid_b26_concept_target_endpoint.aol.binding.yaml'),
    );
    expect(report.allFindings.filter((f) => f.severity === Severity.ERROR)).toEqual([]);
  });

  it('B26 removed: concept classes may be bound for query-only', () => {
    const report = validate(
      bindingFixturePath('valid_b26_concept_class_binding.aol.binding.yaml'),
    );
    expect(findingsFor(report, 'B26', Severity.ERROR)).toEqual([]);
  });

  it('valid relationship binding produces zero errors', () => {
    const report = validate(
      bindingFixturePath('valid_relationship_binding.aol.binding.yaml'),
    );
    const errors = report.allFindings.filter((f) => f.severity === Severity.ERROR);
    expect(
      errors.length,
      `Expected 0 errors, got ${errors.length}: ${JSON.stringify(errors.map((e) => e.message))}`,
    ).toBe(0);
  });
});

// ── TestBindingIntegration ──────────────────────────────────────────────────

describe('binding integration', () => {
  it('the ERP binding example validates clean', () => {
    // Python reads <repo>/examples/erp.pg.aol.binding.yaml; the packaged
    // mirror of that example lives under the aol-data-binding skill references
    // (ontology byte-identical, binding differs only in one trailing comment).
    const report = validate(
      join(fixturesDir, '../../../../skills/aol/subskills/aol-data-binding/references/erp.pg.aol.binding.yaml'),
    );
    expect(
      report.errorCount,
      `ERP binding should have 0 errors, got ${report.errorCount}: ${report.formatText()}`,
    ).toBe(0);
  });

  it('listRules() includes binding rules when ruleType="binding"', () => {
    const core = listRules('core');
    const binding = listRules('binding');
    const allRules = listRules();
    expect(Object.keys(binding).length).toBeGreaterThan(0);
    expect('B1' in binding).toBe(true);
    expect('B6' in binding).toBe(true);
    expect(Object.keys(allRules).length).toBe(
      Object.keys(core).length + Object.keys(binding).length,
    );
  });
});

// ── TestB27BoundOntologyVersion ─────────────────────────────────────────────

describe('B27: boundOntologyVersion', () => {
  function findingsForFixture(name: string, ruleId: string) {
    const report = validate(bindingFixturePath(name));
    return findingsFor(report, ruleId);
  }

  it('version mismatch → one B27 error naming both versions', () => {
    const findings = findingsForFixture('err_b27_version_mismatch.aol.binding.yaml', 'B27');
    expect(findings.length).toBe(1);
    expect(findings[0].severity).toBe(Severity.ERROR);
    expect(findings[0].message).toBe(
      "boundOntologyVersion '9.9.9' does not match ontology 'test.binding'. " +
        'Found versions: 1.0.0.',
    );
    expect(findings[0].context).toEqual({
      bound_ontology: 'test.binding',
      declared_version: '9.9.9',
      found_versions: '1.0.0',
    });
    // B1 suppression branch: name matched, version did not → no duplicate.
    expect(findingsForFixture('err_b27_version_mismatch.aol.binding.yaml', 'B1')).toEqual([]);
  });

  it('valid_basic pinned 1.0.0 matches test.binding → no B27', () => {
    expect(findingsForFixture('valid_basic.aol.binding.yaml', 'B27')).toEqual([]);
  });

  it('skipped when the ontology is missing (B1 owns that root cause)', () => {
    const fixture = 'err_b1_ontology_not_found.aol.binding.yaml';
    expect(findingsForFixture(fixture, 'B27')).toEqual([]);
    expect(findingsForFixture(fixture, 'B1')).not.toEqual([]);
  });

  it('empty boundOntologyVersion → B27 error (rule direct call)', () => {
    // Python test_b27_reports_empty_version drives check_bound_ontology_version
    // directly with the explicit ontology doc. The TS contract requires a
    // non-null ontologyResolution (the memory signal is null), so the test
    // pre-seeds exactly what validateBinding's explicit-doc branch would
    // write for this name+version match — the declared-empty branch never
    // reads the resolution, so findings are unchanged.
    const bindingDoc = loadBindingFile(bindingFixturePath('valid_basic.aol.binding.yaml'));
    bindingDoc.boundOntologyVersion = '';
    const ontologyDoc = loadAolFile(bindingFixturePath('test_ontology.aol.yaml'));
    bindingDoc.ontologyResolution = { doc: ontologyDoc, nameMatches: [ontologyDoc] };

    const findings = (getRule('B27')!.fn as BindingRuleFn)(bindingDoc, ontologyDoc);
    expect(findings.length).toBe(1);
    expect(findings[0].ruleId).toBe('B27');
    expect(findings[0].message).toBe('boundOntologyVersion is empty or missing.');
    expect(findings[0].context).toEqual({ bound_ontology: 'test.binding' });
  });

  it('two same-name ontologies (1.0.0/2.0.0): pin 2.0.0 → no B27, no B2', () => {
    const fixture = 'versioned/pin_v2.aol.binding.yaml';
    expect(findingsForFixture(fixture, 'B27')).toEqual([]);
    expect(findingsForFixture(fixture, 'B2')).toEqual([]);
  });

  it('unmatched pin lists all candidate versions and never borrows another file', () => {
    const fixture = 'versioned/pin_unknown.aol.binding.yaml';
    const findings = findingsForFixture(fixture, 'B27');
    expect(findings.length).toBe(1);
    expect(findings[0].message).toBe(
      "boundOntologyVersion '9.9.9' does not match ontology 'test.versioned'. " +
        'Found versions: 1.0.0, 2.0.0.',
    );
    expect(findings[0].context).toEqual({
      bound_ontology: 'test.versioned',
      declared_version: '9.9.9',
      found_versions: '1.0.0, 2.0.0',
    });
    expect(findingsForFixture(fixture, 'B1')).toEqual([]);
    expect(findingsForFixture(fixture, 'B2')).toEqual([]);
  });

  it('ontology declares no version → one B27 saying so', () => {
    const findings = findingsForFixture('nover/pin.aol.binding.yaml', 'B27');
    expect(findings.length).toBe(1);
    expect(findings[0].message).toBe(
      "Ontology 'test.nover' declares no version; boundOntologyVersion cannot be pinned.",
    );
    expect(findings[0].context).toEqual({
      bound_ontology: 'test.nover',
      declared_version: '1.0.0',
    });
  });
});

// ── resolveOntology dot-prefixed candidates (pathlib parity) ───────────────

describe('discovery dot-candidate parity (pathlib glob includes hidden names)', () => {
  // Reviewer-probed: `Path.glob('*.aol.yaml')` MATCHES dot-prefixed files
  // (unlike the glob module), and sorted() puts '.draft' first. Layout and
  // expected findings generated by a read-only python3 probe over the same
  // temp structure (task-9-report fix section).
  const DOT = `ontology: dot.probe
version: 2.0.0
classes:
  OnlyInDot:
    properties:
      id: {type: string}
`;
  const MAIN = `ontology: dot.probe
version: 1.0.0
classes:
  Person:
    properties:
      name: {type: string, required: true}
`;
  const BINDING_UNKNOWN = `binding: dot.probe.unknown
boundOntology: dot.probe
boundOntologyVersion: 9.9.9
datasources:
  db:
    type: rdbms
    connection: db
    tables:
      persons:
        keys: {primary: [name]}
        columns:
          name: {type: string}
classBindings:
  Person:
    source: db.tables.persons
    mappings: {name: name}
`;
  const BINDING_DOT = BINDING_UNKNOWN.replace(
    'dot.probe.unknown',
    'dot.probe.dot',
  ).replace('boundOntologyVersion: 9.9.9', 'boundOntologyVersion: 2.0.0');

  function probeLayout(bindingName: string, bindingContent: string) {
    const dir = mkdtempSync(join(tmpdir(), 'aol-dot-'));
    try {
      writeFileSync(join(dir, '.draft.aol.yaml'), DOT);
      writeFileSync(join(dir, 'main.aol.yaml'), MAIN);
      const bpath = join(dir, `${bindingName}.aol.binding.yaml`);
      writeFileSync(bpath, bindingContent);
      return validate(bpath);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('unknown pin lists the dot candidate first: Found versions: 2.0.0, 1.0.0.', () => {
    const report = probeLayout('unknown', BINDING_UNKNOWN);
    const b27 = findingsFor(report, 'B27', Severity.ERROR);
    expect(b27.length).toBe(1);
    expect(b27[0].message).toBe(
      "boundOntologyVersion '9.9.9' does not match ontology 'dot.probe'. " +
        'Found versions: 2.0.0, 1.0.0.',
    );
    expect(b27[0].context).toEqual({
      bound_ontology: 'dot.probe',
      declared_version: '9.9.9',
      found_versions: '2.0.0, 1.0.0',
    });
    expect(findingsFor(report, 'B1')).toEqual([]);
    expect(findingsFor(report, 'B2')).toEqual([]);
  });

  it('pin 2.0.0 selects the dot-prefixed doc: B2 runs on it, no B27/B1', () => {
    const report = probeLayout('dotpin', BINDING_DOT);
    const b2 = findingsFor(report, 'B2', Severity.ERROR);
    expect(b2.length).toBe(1);
    expect(b2[0].message).toBe(
      "Class 'Person' in classBindings is not defined in ontology 'dot.probe'.",
    );
    expect(b2[0].context).toEqual({ class_name: 'Person', ontology: 'dot.probe' });
    expect(findingsFor(report, 'B27')).toEqual([]);
    expect(findingsFor(report, 'B1')).toEqual([]);
  });
});
