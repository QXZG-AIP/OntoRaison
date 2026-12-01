/**
 * Binding intra-document semantic rules: B6, B8, B10, B14, B15, B17, B19,
 * B20, B22, B28, B30, B32, B33.
 *
 * Port of the intra-rule cases from $PY/tests/test_binding.py:
 * `TestBindingSemanticRules.test_b6_source_path_invalid`, the B14/B15/B17/
 * B19/B20/B22 members of `TestRelationshipBindingRules`, and TestPropsIntraRules
 * (the cross-document cases B1/B2/B4/B7/B11/B12/B13/B27/B29/B31 and the
 * `validate()`-level "valid binding" checks stay with Task 9). Fixture cases
 * keep the Python
 * `validate(str(filepath))` driver and the same per-rule filters — B8/B10
 * findings emitted alongside (visible in the Python probe output) are ignored
 * exactly like the original asserts do.
 *
 * B8 and B10 have no case in the Python suite; the direct rule-level tests
 * below close that coverage gap. Their messages/contexts were pinned by
 * running the Python rule functions on the identical inline documents
 * (see task-8-report.md probe log), so wording stays verbatim.
 */
import { describe, expect, it } from 'vitest';
import { Severity, type Finding, type ValidationReport } from '../src/report.js';
import { SemanticValidator } from '../src/semanticValidator.js';
import { parseAolContent } from '../src/parser.js';
import { parseBindingContent } from '../src/bindingParser.js';
import { validate } from '../src/index.js';
import { fixturesDir } from './helpers.js';

const bindingFixturePath = (name: string): string =>
  `${fixturesDir}/binding/${name}.aol.binding.yaml`;

/** Python `[f for fr in report.file_reports for f in fr.findings if f.rule_id == rid]`. */
function findingsOf(report: ValidationReport, ruleId: string): Finding[] {
  return report.allFindings.filter((f) => f.ruleId === ruleId);
}

/** Run one binding rule in isolation (direct rule-level tests). */
function runBindingRule(
  ruleId: string,
  bindingYaml: string,
  ontologyYaml?: string,
): Finding[] {
  const bindingDoc = parseBindingContent(bindingYaml, '<inline>');
  const ontologyDoc =
    ontologyYaml === undefined ? null : parseAolContent(ontologyYaml, '<inline>');
  return new SemanticValidator({ ruleIds: [ruleId] }).validateBinding(
    bindingDoc,
    ontologyDoc,
  );
}

// ── B6 (fixture) ─────────────────────────────────────────────────────────────

describe('TestBindingSemanticRules', () => {
  it('b6_source_path_invalid', () => {
    // test_b6_source_path_invalid
    const report = validate(bindingFixturePath('err_b6_source_path_invalid'));
    const errors = findingsOf(report, 'B6').filter((f) => f.severity === Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });
});

// ── B14 / B15 / B17 / B19 / B20 / B22 (fixtures) ─────────────────────────────

describe('TestRelationshipBindingRules (intra subset)', () => {
  it('b14_datasource_not_found', () => {
    // test_b14_datasource_not_found
    const report = validate(bindingFixturePath('err_b14_datasource_not_found'));
    const errors = findingsOf(report, 'B14').filter((f) => f.severity === Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });

  it('b15_keys_empty is caught by schema or semantic layer', () => {
    // test_b15_keys_empty — keys: [] trips the schema minItems before the
    // semantic layer can run (semantics are skipped on schema errors), same
    // as in Python; the original assert accepts either rule ID.
    const report = validate(bindingFixturePath('err_b15_keys_empty'));
    const errors = report.allFindings.filter(
      (f) => (f.ruleId === 'B15' || f.ruleId === 'SCHEMA') && f.severity === Severity.ERROR,
    );
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });

  it('b17_joinOn_length_mismatch', () => {
    // test_b17_joinOn_length_mismatch
    const report = validate(bindingFixturePath('err_b17_joinOn_length_mismatch'));
    const errors = findingsOf(report, 'B17').filter((f) => f.severity === Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });

  it('b19_bridge_source_join_length', () => {
    // test_b19_bridge_source_join_length
    const report = validate(bindingFixturePath('err_b19_bridge_source_join_length'));
    const errors = findingsOf(report, 'B19').filter((f) => f.severity === Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });

  it('b20_bridge_target_join_length', () => {
    // test_b20_bridge_target_join_length
    const report = validate(bindingFixturePath('err_b20_bridge_target_join_length'));
    const errors = findingsOf(report, 'B20').filter((f) => f.severity === Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });

  it('b22_column_not_declared stays a warning on tables/views', () => {
    // test_b22_column_not_declared
    const report = validate(bindingFixturePath('warn_b22_column_not_declared'));
    const warnings = findingsOf(report, 'B22').filter((f) => f.severity === Severity.WARNING);
    expect(warnings.length).toBeGreaterThanOrEqual(1);
  });

  it('b22_query_join_col_missing_is_error', () => {
    // test_b22_query_join_col_missing_is_error
    const report = validate(bindingFixturePath('err_b22_query_join_col_missing'));
    const errors = findingsOf(report, 'B22').filter((f) => f.severity === Severity.ERROR);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors.some((e) => e.message.includes('org_id'))).toBe(true);
  });

  it('b22_query_keys_missing_is_error_tables_join_warns', () => {
    // test_b22_query_keys_missing_is_error_tables_join_warns
    const report = validate(bindingFixturePath('err_b22_query_keys_missing'));
    const findings = findingsOf(report, 'B22');
    const errors = findings.filter((f) => f.severity === Severity.ERROR);
    const warnings = findings.filter((f) => f.severity === Severity.WARNING);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors.some((e) => e.message.includes('org_code'))).toBe(true);
    expect(warnings.length).toBeGreaterThanOrEqual(1);
  });
});

// ── B8 — type compatibility table (no Python test exists; probed wording) ────

const B8_ONTOLOGY = `
ontology: test.b8
version: 1.0.0
classes:
  Person:
    properties:
      age: { type: integer }
      name: { type: string }
      joined: { type: date }
      email: { type: uri }
      active: { type: boolean }
`;

const B8_BINDING = `
binding: test.b8
boundOntology: test.b8
boundOntologyVersion: 1.0.0
datasources:
  db:
    type: rdbms
    connection: db
    tables:
      persons:
        keys: { primary: [id] }
        columns:
          id: { type: string }
          age_col: { type: string }
          name_col: { type: uri }
          joined_col: { type: datetime }
          email_col: { type: string }
          active_col: { type: string }
    queries:
      nokeys_q:
        sql: SELECT 1
classBindings:
  Person:
    source: db.tables.persons
    mappings:
      age: age_col
      name: name_col
      joined: joined_col
      email: email_col
      active: active_col
      nickname: null
`;

describe('B8 — AOL type vs declared column type', () => {
  it('warns exactly on the incompatible pairs of the compatibility table', () => {
    // Python probe: integer→string and boolean→string warn; string→uri,
    // date→datetime, uri→string pass; `nickname: null` exclusion is skipped.
    const findings = runBindingRule('B8', B8_BINDING, B8_ONTOLOGY);
    expect(
      findings.map((f) => ({ ruleId: f.ruleId, severity: f.severity, message: f.message, context: f.context })),
    ).toEqual([
      {
        ruleId: 'B8',
        severity: Severity.WARNING,
        message:
          "AOL property 'age' type 'integer' may be incompatible with column " +
          "'age_col' declared type 'string'.",
        context: {
          class: 'Person',
          property: 'age',
          property_type: 'integer',
          column: 'age_col',
          column_type: 'string',
        },
      },
      {
        ruleId: 'B8',
        severity: Severity.WARNING,
        message:
          "AOL property 'active' type 'boolean' may be incompatible with column " +
          "'active_col' declared type 'string'.",
        context: {
          class: 'Person',
          property: 'active',
          property_type: 'boolean',
          column: 'active_col',
          column_type: 'string',
        },
      },
    ]);
    // location: prop.location (Python `or cb.location` fallback not reached)
    expect(findings.map((f) => f.location?.filePath)).toEqual(['<inline>', '<inline>']);
  });

  it('returns nothing without an ontology document', () => {
    // check_type_compatibility(bdoc, None) → []
    expect(runBindingRule('B8', B8_BINDING)).toEqual([]);
  });

  it('skips classes absent from the ontology (B2 handles them)', () => {
    const findings = runBindingRule(
      'B8',
      B8_BINDING.replace('  Person:\n    source: db.tables.persons', '  Ghost:\n    source: db.tables.persons'),
      B8_ONTOLOGY,
    );
    expect(findings).toEqual([]);
  });

  it('skips resources without declared columns', () => {
    const findings = runBindingRule(
      'B8',
      B8_BINDING.replace('source: db.tables.persons', 'source: db.queries.nokeys_q'),
      B8_ONTOLOGY,
    );
    expect(findings).toEqual([]);
  });
});

// ── B10 — keys.primary fallback chain (no Python test exists; probed wording) ─

const B10_HEADER = `binding: t\nboundOntology: t\nboundOntologyVersion: ''\n`;

function b10Datasources(body: string): string {
  return (
    B10_HEADER +
    'datasources:\n  db:\n    type: rdbms\n    connection: db\n' +
    body
  );
}

describe('B10 — primary key fallback tiers', () => {
  it('tier 1: class-level keys.primary satisfies the check', () => {
    const findings = runBindingRule(
      'B10',
      b10Datasources('    tables:\n      persons: {}\nclassBindings:\n  Person:\n    source: db.tables.persons\n    keys: { primary: [id] }\n    mappings: {}\n'),
    );
    expect(findings).toEqual([]);
  });

  it('tier 2: resource-level keys.primary on a table satisfies the check', () => {
    const findings = runBindingRule(
      'B10',
      b10Datasources('    tables:\n      persons:\n        keys: { primary: [id] }\nclassBindings:\n  Person:\n    source: db.tables.persons\n    mappings: {}\n'),
    );
    expect(findings).toEqual([]);
  });

  it('tier 2: resource-level keys.primary on a named query satisfies the check', () => {
    const findings = runBindingRule(
      'B10',
      b10Datasources('    queries:\n      q1:\n        sql: SELECT 1\n        keys: { primary: [id] }\nclassBindings:\n  Person:\n    source: db.queries.q1\n    mappings: {}\n'),
    );
    expect(findings).toEqual([]);
  });

  it('errors when neither tier sets keys.primary', () => {
    const findings = runBindingRule(
      'B10',
      b10Datasources('    tables:\n      persons: {}\nclassBindings:\n  Person:\n    source: db.tables.persons\n    mappings: {}\n'),
    );
    expect({
      ruleId: findings[0].ruleId,
      severity: findings[0].severity,
      message: findings[0].message,
      context: findings[0].context,
      location: findings[0].location?.filePath,
    }).toEqual({
      ruleId: 'B10',
      severity: Severity.ERROR,
      message:
        "Primary key cannot be determined for class 'Person' — neither " +
        'class-level nor resource-level keys.primary is set. Toolchain will ' +
        'attempt DB metadata auto-discovery at runtime.',
      context: { class: 'Person', source: 'db.tables.persons' },
      location: '<inline>',
    });
  });

  it('errors on an unresolvable source path with no class-level keys', () => {
    // 2-segment path: tier 2 is skipped entirely (len(parts) != 3).
    const findings = runBindingRule(
      'B10',
      B10_HEADER +
        'datasources:\n  db:\n    type: rdbms\n    connection: db\nclassBindings:\n  Person:\n    source: db.persons\n    mappings: {}\n',
    );
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toBe(
      "Primary key cannot be determined for class 'Person' — neither " +
        'class-level nor resource-level keys.primary is set. Toolchain will ' +
        'attempt DB metadata auto-discovery at runtime.',
    );
    expect(findings[0].context).toEqual({ class: 'Person', source: 'db.persons' });
  });
});

// ── Edge-property props rules (B28/B30/B32/B33) ─────────────────────────────

describe('TestPropsIntraRules', () => {
  it('B28: props.datasource path does not resolve', () => {
    const report = validate(bindingFixturePath('err_b28_props_datasource_missing'));
    const errs = findingsOf(report, 'B28').filter((f) => f.severity === Severity.ERROR);
    expect(errs.length).toBeGreaterThanOrEqual(1);
    expect(errs[0].message).toBe(
      "props.datasource 'testdb.tables.ghost' in relationship " +
        "'worksFor' does not resolve to a valid resource.",
    );
    expect(errs[0].context).toEqual({
      relationship: 'worksFor',
      datasource: 'testdb.tables.ghost',
    });
  });

  it('B30: missing column on a named query is an ERROR', () => {
    const report = validate(bindingFixturePath('err_b30_query_props_col_missing'));
    const errs = findingsOf(report, 'B30').filter((f) => f.severity === Severity.ERROR);
    expect(errs.length).toBeGreaterThanOrEqual(1);
    expect(errs[0].message).toBe(
      "props column(s) ['since_col'] of relationship 'worksFor' are not " +
        "projected by resource 'testdb.queries.orgs_q' columns.",
    );
    expect(errs[0].context).toEqual({
      relationship: 'worksFor',
      columns: ['since_col'],
      datasource: 'testdb.queries.orgs_q',
      resource_type: 'queries',
    });
  });

  it('B30: missing column on a table is a WARNING', () => {
    const report = validate(bindingFixturePath('warn_b30_props_col_not_declared'));
    const warns = findingsOf(report, 'B30').filter((f) => f.severity === Severity.WARNING);
    expect(warns.length).toBeGreaterThanOrEqual(1);
    expect(warns[0].message).toBe(
      "props column(s) ['ghost_col'] of relationship 'worksFor' are not " +
        "declared in resource 'testdb.tables.employees' columns.",
    );
    expect(warns[0].context).toEqual({
      relationship: 'worksFor',
      columns: ['ghost_col'],
      datasource: 'testdb.tables.employees',
      resource_type: 'tables',
    });
  });

  it('B32: edge-property type vs declared column type warns', () => {
    const report = validate(bindingFixturePath('warn_b32_props_type_mismatch'));
    const warns = findingsOf(report, 'B32').filter((f) => f.severity === Severity.WARNING);
    expect(warns.length).toBeGreaterThanOrEqual(1);
    expect(warns[0].message).toBe(
      "Edge property 'worksFor.since' type 'date' may be incompatible " +
        "with column 'role_col' declared type 'string'.",
    );
    expect(warns[0].context).toEqual({
      relationship: 'worksFor',
      property: 'since',
      property_type: 'date',
      column: 'role_col',
      column_type: 'string',
    });
  });

  it('B33: props.datasource must be a topology resource', () => {
    const report = validate(bindingFixturePath('err_b33_props_not_topology'));
    const errs = findingsOf(report, 'B33').filter((f) => f.severity === Severity.ERROR);
    expect(errs.length).toBeGreaterThanOrEqual(1);
    expect(errs[0].message).toBe(
      "props.datasource 'testdb.tables.management' of relationship " +
        "'worksFor' must equal one of the topology resources " +
        "['testdb.tables.employees', 'testdb.tables.organizations'] " +
        '(independent edge tables are not supported yet).',
    );
    expect(errs[0].context).toEqual({
      relationship: 'worksFor',
      datasource: 'testdb.tables.management',
      allowed: ['testdb.tables.employees', 'testdb.tables.organizations'],
    });
  });

  it('valid props fixtures have no B28/B30/B32/B33 findings and zero errors', () => {
    for (const name of ['valid_props_fk', 'valid_props_bridge']) {
      const report = validate(bindingFixturePath(name));
      for (const rule of ['B28', 'B30', 'B32', 'B33']) {
        expect(findingsOf(report, rule), `${name} should not trigger ${rule}`).toEqual([]);
      }
      // Python TestPropsParsing.test_props_fixtures_pass_schema_and_validate:
      // both fixtures pass schema and every semantic rule without a single error.
      const errors = report.allFindings.filter((f) => f.severity === Severity.ERROR);
      expect(errors, `${name} should have no errors`).toEqual([]);
    }
  });
});
