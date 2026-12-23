import { describe, expect, it } from 'vitest';
import { parseOntology } from '../model';
import type { LocatedIssue } from './types';
import { runOntologyHealthCheck, scoreFor } from './health';

const ONTOLOGY = `ontology: plant
version: 1.0.0
displayName: Plant
classes:
  Line:
    displayName: 产线
    properties:
      code: { type: string, required: true }
  Station:
    displayName: 工位
    properties:
      name: { type: string }
relationships: {}
`;

const ONTOLOGY_WITH_METRICS = `${ONTOLOGY}
metrics:
  output:
    facts: [Line]
    dimensions: []
    derivedFrom: []
    judgedBy: []
  pass_rate:
    facts: [Line]
    dimensions: []
    derivedFrom: [output]
    judgedBy: [missing_standard]
`;

const BINDING = `binding: plant-v1
boundOntology: plant
boundOntologyVersion: 1.0.0
datasources: { plant: { type: rdbms, connection: plant, tables: { line: { columns: { code: { type: string } } } } } }
classBindings:
  Line:
    source: plant.tables.line
    keys: { primary: [code] }
    mappings: { code: code }
`;

function warning(over: Partial<LocatedIssue> = {}): LocatedIssue {
  return {
    severity: 'warning',
    targetKind: 'class',
    targetName: 'Line',
    message: 'displayName should be unique',
    ruleId: 'R20',
    ...over,
  };
}

describe('runOntologyHealthCheck', () => {
  it('reports one actionable binding parse issue instead of missing bindings for each class', () => {
    const report = runOntologyHealthCheck({
      model: parseOntology('ontology: plant\nclasses:\n  A: {}\n  B: {}\n'),
      bindingContent: 'classBindings: [unterminated',
    });
    expect(report.items).toEqual([
      { domain: 'bindingCoverage', id: 'binding:invalid', target: expect.any(String) },
    ]);
  });

  it('reports an unbound ontology as one item, not one per class', () => {
    const report = runOntologyHealthCheck({ model: parseOntology(ONTOLOGY), bindingContent: '' });
    const binding = report.items.filter((item) => item.domain === 'bindingCoverage');
    expect(binding).toHaveLength(1);
    expect(binding[0].id).toBe('binding:missing');
  });

  it('flags classes and relationships that a binding leaves out', () => {
    const report = runOntologyHealthCheck({
      model: parseOntology(ONTOLOGY),
      bindingContent: BINDING,
    });
    const targets = report.items
      .filter((item) => item.domain === 'bindingCoverage')
      .map((item) => item.id);
    expect(targets).toContain('binding:class:Station');
    expect(targets).not.toContain('binding:class:Line');
  });

  it('flags binding entries that no longer exist in the ontology', () => {
    const orphan = `binding: plant-v1
boundOntology: plant
boundOntologyVersion: 1.0.0
datasources: { plant: { type: rdbms, connection: plant, tables: { line: { columns: { code: { type: string } } } } } }
classBindings:
  Line:
    source: plant.tables.line
    mappings: { code: code }
  Ghost:
    source: plant.tables.line
    mappings: { code: code }
relationshipBindings:
  runs:
    source: { class: Line, datasource: plant.tables.line, keys: [code] }
    target: { class: Station, datasource: plant.tables.line, keys: [code] }
`;
    const report = runOntologyHealthCheck({
      model: parseOntology(ONTOLOGY),
      bindingContent: orphan,
    });
    const targets = report.items
      .filter((item) => item.domain === 'bindingCoverage')
      .map((item) => item.id);
    expect(targets).toContain('binding:orphanClass:Ghost');
    expect(targets).toContain('binding:orphanRelationship:runs');
  });

  it('flags metrics without a standard and standards that are missing', () => {
    const report = runOntologyHealthCheck({
      model: parseOntology(ONTOLOGY_WITH_METRICS),
      bindingContent: '',
    });
    const ids = report.items
      .filter((item) => item.domain === 'metricCompleteness')
      .map((item) => item.id);
    expect(ids).toContain('metric:unjudged:output');
    expect(ids).toContain('metric:missingStandard:pass_rate:missing_standard');
    expect(ids).not.toContain('metric:missingSource:pass_rate:output');
  });

  it('does not flag derivedFrom references that resolve', () => {
    const ontology = ONTOLOGY_WITH_METRICS.replace('judgedBy: [missing_standard]', 'judgedBy: []');
    const report = runOntologyHealthCheck({ model: parseOntology(ontology), bindingContent: '' });
    const ids = report.items
      .filter((item) => item.domain === 'metricCompleteness')
      .map((item) => item.id);
    // pass_rate now has no judgedBy either, so both are reported; the point of this
    // case is that derivedFrom does NOT become a missing source.
    expect(ids).toEqual(['metric:unjudged:output', 'metric:unjudged:pass_rate']);
    expect(ids).not.toContain('metric:missingSource:pass_rate:output');
  });

  it('only counts worth-worthy pending calibers', () => {
    const clean = runOntologyHealthCheck({
      model: parseOntology(ONTOLOGY),
      bindingContent: BINDING,
      pendingCalibers: 0,
    });
    expect(clean.items.some((item) => item.domain === 'caliberConfirmation')).toBe(false);

    const pending = runOntologyHealthCheck({
      model: parseOntology(ONTOLOGY),
      bindingContent: BINDING,
      pendingCalibers: 3,
    });
    expect(pending.items.some((item) => item.domain === 'caliberConfirmation')).toBe(true);
  });

  it('flags an applied version that is behind the newest one', () => {
    const stale = runOntologyHealthCheck({
      model: parseOntology(ONTOLOGY),
      bindingContent: BINDING,
      appliedVersionNumber: 2,
      headVersionNumber: 5,
    });
    expect(stale.items.some((item) => item.id === 'version:stale')).toBe(true);

    const current = runOntologyHealthCheck({
      model: parseOntology(ONTOLOGY),
      bindingContent: BINDING,
      appliedVersionNumber: 5,
      headVersionNumber: 5,
    });
    expect(current.items.some((item) => item.domain === 'versionState')).toBe(false);
  });

  it('surfaces naming warnings in their own domain', () => {
    const report = runOntologyHealthCheck({
      model: parseOntology(ONTOLOGY),
      bindingContent: BINDING,
      issues: [warning(), warning({ ruleId: 'R53' })],
    });
    // R53 is a hard error rule, not a hygiene warning, so it is not counted here.
    expect(report.items.filter((item) => item.domain === 'namingAndOrphans')).toHaveLength(1);
  });

  it('scores a full ontology at 100 and a broken one lower', () => {
    const perfect = runOntologyHealthCheck({
      model: parseOntology(ONTOLOGY),
      bindingContent: `binding: plant-v1
boundOntology: plant
boundOntologyVersion: 1.0.0
datasources: { plant: { type: rdbms, connection: plant, tables: { line: { columns: { code: { type: string } } }, station: { columns: { name: { type: string } } } } } }
classBindings:
  Line:
    source: plant.tables.line
    keys: { primary: [code] }
    mappings: { code: code }
  Station:
    source: plant.tables.station
    keys: { primary: [name] }
    mappings: { name: name }
`,
      pendingCalibers: 0,
      appliedVersionNumber: 5,
      headVersionNumber: 5,
    });
    expect(perfect.items).toHaveLength(0);
    expect(perfect.score).toBe(100);

    const broken = runOntologyHealthCheck({
      model: parseOntology(ONTOLOGY_WITH_METRICS),
      bindingContent: '',
      pendingCalibers: 4,
      issues: [warning()],
    });
    expect(broken.score).toBeLessThan(100);
    // binding coverage + metric completeness + caliber + naming all failed.
    expect(scoreFor(broken.items)).toBe(broken.score);
  });
});