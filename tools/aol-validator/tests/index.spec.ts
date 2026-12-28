/**
 * Public API smoke tests (src/index.ts): validate / validateContent /
 * validatePair / validatePairContent / listRules / isBindingFileName.
 *
 * Task 5 landed the engine with an empty registry; Tasks 6–9 completed the
 * rule set, now 23 core + 26 binding rules (49 total). Cross-document rules
 * guard on `ontologyResolution` — memory
 * calls set it to `null` (no ontology, no disk, no cross-doc findings; M8),
 * file-path calls run the resolveOntology disk discovery.
 *
 * PARSE message pins:
 * - path versions verbatim from __init__.py:150-160 / 188-199 / 122-126;
 * - `Failed to parse content: <err>` is a deliberate TS-only addition —
 *   Python has no memory entry point (controller ruling 3).
 *
 * Controller ruling 6 deviation (approved by Main): `validateContent('ontology: x\n')`
 * cannot produce SCHEMA errors — the bundled core schema's root `required`
 * is `["ontology"]` only (identical to $PY/_schemas). The root-required case
 * is pinned with content that omits `ontology` instead.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AolDocument } from '../src/model.js';
import { Severity } from '../src/report.js';
import { getRuleIds, register } from '../src/rules/base.js';
import {
  VERSION,
  isBindingFileName,
  listRules,
  validate,
  validateContent,
  validatePair,
  validatePairContent,
} from '../src/index.js';
import { assertHasError, assertNoError, fixturesDir, validateFixture } from './helpers.js';

const bindingFixtureContent = (): string =>
  readFileSync(`${fixturesDir}/binding/valid_basic.aol.binding.yaml`, 'utf-8');
const matchingOntologyContent = (): string =>
  readFileSync(`${fixturesDir}/binding/test_ontology.aol.yaml`, 'utf-8');

// ── Module surface ──────────────────────────────────────────────────────────

describe('package surface', () => {
  it('VERSION matches package.json', () => {
    expect(VERSION).toBe('0.1.0');
  });

  it('listRules reflects the 23 core + 26 binding rules (verbatim descriptions)', () => {
    // Tasks 6/7 pin the core rule set; Tasks 8/9 pin the full binding set —
    // descriptions verbatim from the Python `get_all_rules()` dump (see the
    // task-8/task-9 report probes). The binding map now leads with the
    // crossref section (B1, B27, B2, B4, B7, B11, B12, B13, B29, B31) before
    // the intra section (B6…B22, B28, B30, B32, B33, B36), mirroring
    // rules/__init__.py import order. T-
    // probes are registered only inside later test bodies and never reach
    // this assertion (declaration order).
    const core = listRules('core');
    expect(core).toEqual({
      R6: 'Term names must not be datatype keywords',
      R9: 'Unqualified Term references must resolve within the current module',
      R10: 'Cross-section name uniqueness (classes/relationships/metrics/standards/individuals)',
      R11: 'Duplicate import alias detection',
      R12: 'Import alias conflicts with other module names',
      R13: 'Import alias/module must not shadow own ontology name',
      R18: 'min must not exceed max',
      R19: 'minLength must not exceed maxLength',
      R20: 'minCount must not exceed maxCount',
      R21: "type: enum must provide 'values'",
      R22: 'type: array should specify items schema',
      R30: 'from/to in relationships must reference declared classes',
      R59: 'Individual type must reference a declared class',
      R60: 'Individual properties must conform to the owning class constraints',
      R43:
        "'required: true' is syntactic sugar for 'minCount: 1' — " +
        'both together may be redundant or contradictory',
      R53: 'Metric facts must reference declared classes',
      R54: 'Metric dimensions must reference declared classes or their data properties',
      R55: 'Metric derivedFrom must reference declared metrics without cycles',
      R56:
        'Derived metric dimensions must be within the intersection of base metric dimensions',
      R57: 'Derived metric facts should cover the facts of its base metrics',
      R58: 'Metric judgedBy must reference declared standards',
      R61: 'Metric timeDimensions must reference declared date/datetime data properties',
      R62: 'Metric dimensions must not contain local date/datetime property references',
    });
    const binding = listRules('binding');
    expect(binding).toEqual({
      B1: 'boundOntology must point to an existing ontology file',
      B27: "boundOntologyVersion must match the bound ontology's version",
      B2: 'classBindings keys must exist as classes in the ontology',
      B4: 'mappings keys must be properties of the target class',
      B7: 'Required property absent from mappings',
      B11: 'relationshipBindings keys must exist in ontology relationships',
      B12: "source.class must match the relationship's from",
      B13: "target.class must match the relationship's to",
      B29: 'props.mappings keys must be edge properties of the relationship',
      B31: 'Required edge property absent from props.mappings',
      B34: 'value-map values must be declared individuals of the endpoint class',
      B37: 'individuals of composite-primary-key classes cannot be materialized',
      B6: 'source path must resolve within datasources',
      B8: 'AOL property type vs declared column type compatibility',
      B10: 'keys.primary cannot be determined after fallback',
      B14: 'relationship binding datasource path must resolve',
      B15: 'source.keys and target.keys must not be empty',
      B17: 'source.joinOn and target.joinOn must have same length',
      B19: 'bridge.sourceJoinOn must match source.keys length',
      B20: 'bridge.targetJoinOn must match target.keys length',
      B22: 'join/key columns should exist in declared resource columns',
      B28: 'props.datasource path must resolve',
      B30: 'props mapping columns should exist in the props resource',
      B32: 'edge property type vs declared column type compatibility',
      B33: 'props.datasource must equal one of the topology resources',
      B36: 'value-map endpoint keys must be single column equal to opposite joinOn',
    });
    expect(listRules()).toEqual({ ...core, ...binding });
  });

  it('getRuleIds matches the Python get_all_rules() order entry for entry', () => {
    // Verbatim topological order from the Python `get_all_rules()` dump
    // (task-9 probe). The bindingCrossref section leads the binding rules
    // (B27 after B1 — already adjacent in registration order), then
    // bindingIntra, then the core interleaving the stable topo-sort yields.
    expect(getRuleIds()).toEqual([
      'B1', 'B27', 'B2', 'B4', 'B7', 'B11', 'B12', 'B13', 'B29', 'B31',
      'B34', 'B37',
      'B6', 'B8', 'B10', 'B14', 'B15', 'B17', 'B19', 'B20', 'B22',
      'B28', 'B30', 'B32', 'B33', 'B36',
      'R43', 'R9', 'R30', 'R59', 'R60', 'R53', 'R54', 'R55', 'R56', 'R57', 'R58',
      'R61', 'R62',
      'R6', 'R10', 'R11', 'R12', 'R13', 'R18', 'R19', 'R20', 'R21', 'R22',
    ]);
  });

  it('isBindingFileName matches .aol.binding. in the lowercased name (__init__.py:48-51)', () => {
    expect(isBindingFileName('erp.pg.aol.binding.yaml')).toBe(true);
    expect(isBindingFileName('ERP.PG.AOL.BINDING.JSON')).toBe(true);
    expect(isBindingFileName('erp.aol.yaml')).toBe(false);
    expect(isBindingFileName('binding.aol.yaml')).toBe(false);
    expect(isBindingFileName('x.aol.bindingyaml')).toBe(false);
  });
});

// ── validate (file path) ────────────────────────────────────────────────────

describe('validate', () => {
  it('clean fixture yields a fully valid report', () => {
    const report = validate(`${fixturesDir}/valid_basic.yaml`);
    expect(report.fileReports).toHaveLength(1);
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.isValid).toBe(true);
    expect(report.allFindings).toEqual([]);
  });

  it('dispatches .aol.binding. paths to the binding pipeline (PARSE wording)', () => {
    // Missing file → loadBindingFile throws → binding-flavored PARSE message.
    const report = validate(`${fixturesDir}/binding/does-not-exist.aol.binding.yaml`);
    const findings = report.allFindings;
    expect(findings).toHaveLength(1);
    expect(findings[0].ruleId).toBe('PARSE');
    expect(findings[0].severity).toBe(Severity.ERROR);
    expect(findings[0].message.startsWith('Failed to parse binding file: ')).toBe(true);
    expect(typeof findings[0].context.exception).toBe('string');
  });

  it('ontology paths get the ontology PARSE wording', () => {
    const report = validate(`${fixturesDir}/does-not-exist.aol.yaml`);
    expect(report.allFindings[0].message.startsWith('Failed to parse file: ')).toBe(true);
  });

  it('validateFixture helper drives the same pipeline', () => {
    const report = validateFixture('valid_basic.yaml');
    expect(report.isValid).toBe(true);
    assertNoError(report, 'SCHEMA');
  });
});

// ── validateContent (memory) ────────────────────────────────────────────────

describe('validateContent', () => {
  it('root-required violation surfaces as SCHEMA errors', () => {
    // See header: uses content WITHOUT `ontology` (ruling-6 deviation).
    const report = validateContent('version: 1.0.0\n');
    expect(report.fileReports).toHaveLength(1);
    expect(report.fileReports[0].filePath).toBe('<content>');
    assertHasError(report, 'SCHEMA');
    expect(report.errorCount).toBe(1);
  });

  it('schema errors block semantics unless continueOnSchemaErrors', () => {
    let probeRan = false;
    register('T-CONT-PROBE', 'core probe', () => {
      probeRan = true;
      return [];
    });

    probeRan = false;
    validateContent('version: 1.0.0\n');
    expect(probeRan).toBe(false); // blocked by the SCHEMA error

    probeRan = false;
    const report = validateContent('version: 1.0.0\n', { continueOnSchemaErrors: true });
    expect(probeRan).toBe(true); // continued
    assertHasError(report, 'SCHEMA'); // schema findings still present
  });

  it('syntactically invalid content → single PARSE error, memory wording (ruling 3)', () => {
    const report = validateContent('ontology: x\n\tclasses:\n      Thing: {}\n');
    const findings = report.allFindings;
    expect(findings).toHaveLength(1);
    expect(findings[0].ruleId).toBe('PARSE');
    expect(findings[0].severity).toBe(Severity.ERROR);
    expect(findings[0].message.startsWith('Failed to parse content: ')).toBe(true);
    expect(typeof findings[0].context.exception).toBe('string');
    expect(findings[0].location).toBeUndefined();
  });

  it('binding content whose parse throws returns a PARSE error, never a crash (ruling 1)', () => {
    // parseBindingContent throws TypeError on `classBindings:` (null container).
    const report = validateContent('binding: x\nclassBindings:\n', { type: 'binding' });
    const parseErrors = report.allFindings.filter(
      (f) => f.ruleId === 'PARSE' && f.severity === Severity.ERROR,
    );
    expect(parseErrors.length).toBeGreaterThanOrEqual(1);
    expect(parseErrors[0].message.startsWith('Failed to parse content: ')).toBe(true);
  });

  it('auto-detects the binding branch from filePath labels', () => {
    // Same content parses fine as ontology (no PARSE) — a PARSE finding here
    // proves the binding branch ran.
    const report = validateContent('binding: x\nclassBindings:\n', {
      filePath: 't.aol.binding.yaml',
    });
    expect(report.fileReports[0].filePath).toBe('t.aol.binding.yaml');
    expect(report.allFindings.some((f) => f.ruleId === 'PARSE')).toBe(true);
  });

  it('memory single binding with no ontology: no cross-doc findings, no disk (ruling 2 / M8)', () => {
    const seen: { ontologyDoc: AolDocument | null; resolution: unknown }[] = [];
    register(
      'T-M8-PROBE',
      'binding probe',
      (bindingDoc, ontologyDoc) => {
        seen.push({ ontologyDoc, resolution: bindingDoc.ontologyResolution });
        return [];
      },
      { ruleType: 'binding' },
    );

    const report = validateContent(bindingFixtureContent(), { type: 'binding' });

    expect(seen).toHaveLength(1);
    expect(seen[0].ontologyDoc).toBeNull();
    expect(seen[0].resolution).toBeNull(); // explicit null = memory "no ontology" signal
    expect(report.allFindings.filter((f) => /^B\d+$/.test(f.ruleId))).toEqual([]);
    expect(report.allFindings).toEqual([]); // crossref guards + clean intra: zero findings
    // Report is in-memory: the '<content>' label, never a discovered file.
    expect(report.fileReports).toHaveLength(1);
    expect(report.fileReports[0].filePath).toBe('<content>');
  });

  it('ontologyContent supplied with a binding delegates to pair semantics', () => {
    const report = validateContent(bindingFixtureContent(), {
      type: 'binding',
      ontologyContent: matchingOntologyContent(),
    });
    expect(report.fileReports).toHaveLength(2);
    expect(report.fileReports[0].filePath).toBe('<ontology>');
    expect(report.fileReports[1].filePath).toBe('<content>');
    expect(report.errorCount).toBe(0);
  });
});

// ── validatePair / validatePairContent ──────────────────────────────────────

describe('validatePair (paths)', () => {
  it('returns two reports for a matching fixture pair', () => {
    const report = validatePair(
      `${fixturesDir}/binding/test_ontology.aol.yaml`,
      `${fixturesDir}/binding/valid_basic.aol.binding.yaml`,
    );
    expect(report.fileReports).toHaveLength(2);
    expect(report.fileReports[0].filePath).toBe(`${fixturesDir}/binding/test_ontology.aol.yaml`);
    expect(report.errorCount).toBe(0);
  });

  it('unparseable binding side gets the pair PARSE wording verbatim', () => {
    const report = validatePair(
      `${fixturesDir}/binding/test_ontology.aol.yaml`,
      `${fixturesDir}/binding/does-not-exist.aol.binding.yaml`,
    );
    const bindingReport = report.fileReports[1];
    expect(bindingReport.findings).toHaveLength(1);
    expect(bindingReport.findings[0].ruleId).toBe('PARSE');
    expect(bindingReport.findings[0].message.startsWith('Failed to validate explicit document pair: ')).toBe(true);
    expect(bindingReport.findings[0].context).toEqual({});
  });
});

describe('validatePairContent (memory)', () => {
  it('returns two FileReports with default labels', () => {
    const report = validatePairContent(matchingOntologyContent(), bindingFixtureContent());
    expect(report.fileReports).toHaveLength(2);
    expect(report.fileReports[0].filePath).toBe('<ontology>');
    expect(report.fileReports[1].filePath).toBe('<binding>');
    expect(report.errorCount).toBe(0);
  });

  it('ontology-side schema error skips binding semantics (validate_pair:119)', () => {
    // additionalProperties:false → unknown field is a root-level SCHEMA error.
    // T-PAIR-PROBE pins the gate behaviorally: with the registry complete
    // (44 rules), binding semantics MUST NOT run when the ontology side
    // errored — the probe's invocation count has to stay 0.
    let pairProbeCalls = 0;
    register(
      'T-PAIR-PROBE',
      'pair gate probe',
      () => {
        pairProbeCalls++;
        return [];
      },
      { ruleType: 'binding' },
    );
    const report = validatePairContent('ontology: x\nunknown_field: 1\n', bindingFixtureContent());
    expect(report.fileReports[0].errorCount).toBeGreaterThan(0);
    expect(pairProbeCalls).toBe(0); // the gate skipped validateBinding entirely
    expect(report.fileReports[1].findings.filter((f) => /^B\d+$/.test(f.ruleId))).toEqual([]);
  });

  it('binding-side schema error also skips binding semantics', () => {
    let pairProbeCalls = 0;
    register(
      'T-PAIR-PROBE',
      'pair gate probe (binding side)',
      () => {
        pairProbeCalls++;
        return [];
      },
      { ruleType: 'binding' },
    );
    const report = validatePairContent(matchingOntologyContent(), 'binding: x\n');
    expect(report.fileReports[1].errorCount).toBeGreaterThan(0);
    expect(pairProbeCalls).toBe(0); // binding-side SCHEMA error also skips semantics
    expect(report.fileReports[1].findings.filter((f) => /^B\d+$/.test(f.ruleId))).toEqual([]);
  });

  it('ontology-side parse failure lands PARSE on the ontology report and skips binding semantics', () => {
    // The tab-indented content throws in the parser; the pair gate must never
    // hand an un-parsed ontology document to validateBinding.
    const report = validatePairContent(
      'ontology: x\n\tclasses:\n      Thing: {}\n',
      bindingFixtureContent(),
    );
    const parseErrors = report.fileReports[0].findings.filter((f) => f.ruleId === 'PARSE');
    expect(parseErrors).toHaveLength(1);
    expect(parseErrors[0].message.startsWith('Failed to parse content: ')).toBe(true);
    // Binding side: parsed + schema-clean, semantics skipped by the gate.
    expect(report.fileReports[1].findings).toEqual([]);
  });

  it('respects custom path labels', () => {
    const report = validatePairContent(matchingOntologyContent(), bindingFixtureContent(), {
      ontologyPath: 'a/ont.aol.yaml',
      bindingPath: 'a/erp.aol.binding.yaml',
    });
    expect(report.fileReports.map((fr) => fr.filePath)).toEqual([
      'a/ont.aol.yaml',
      'a/erp.aol.binding.yaml',
    ]);
  });
});

// ── helpers.ts assertion utilities ──────────────────────────────────────────

describe('test helpers', () => {
  it('assertHasError fails with the verbatim Python message + formatText dump', () => {
    const report = validateFixture('valid_basic.yaml');
    let thrown: Error | undefined;
    try {
      assertHasError(report, 'T-NONEXISTENT-RULE');
    } catch (err) {
      thrown = err as Error;
    }
    expect(thrown).toBeDefined();
    expect(thrown!.message.startsWith(
      "Expected error with rule_id='T-NONEXISTENT-RULE' but found none.\nActual findings:\n",
    )).toBe(true);
    expect(thrown!.message).toContain('Validation complete: 0 error(s), 0 warning(s) in 1 file(s).');
  });

  it('assertNoError passes on a clean report', () => {
    const report = validateFixture('valid_basic.yaml');
    expect(() => assertNoError(report, 'T-NONEXISTENT-RULE')).not.toThrow();
  });
});
