import { describe, expect, it } from 'vitest';
import { locateFinding } from './locate';

describe('locateFinding', () => {
  it('maps metric fact findings to metric targets', () => {
    const issue = locateFinding({
      ruleId: 'R53',
      severity: 'error',
      message: "Metric 'BadMetric' fact 'MissingClass' does not reference a declared class.",
      context: { metric: 'BadMetric', ref: 'MissingClass', field: 'facts' },
    });
    expect(issue).toMatchObject({
      targetKind: 'metric',
      targetName: 'BadMetric',
      classTab: 'metrics',
      severity: 'error',
    });
  });

  it('marks root required metadata as ontology orphans', () => {
    const issue = locateFinding({
      ruleId: 'SCHEMA',
      severity: 'error',
      message: 'ontology is required.',
      location: { key: '(root)', line: -1, column: -1, endLine: -1, filePath: '<content>' },
      context: { validator: 'required' },
    });
    expect(issue.targetKind).toBe('ontology');
  });

  it('maps schema class property paths', () => {
    const issue = locateFinding({
      ruleId: 'SCHEMA',
      severity: 'error',
      message: 'must be object',
      location: { key: 'classes.Order.properties.qty' },
      context: {},
    });
    expect(issue).toMatchObject({
      targetKind: 'property',
      targetName: 'qty',
      ownerClass: 'Order',
      classTab: 'properties',
    });
  });

  it('maps R59 and R60 findings onto the individual YAML path', () => {
    const typeIssue = locateFinding({
      ruleId: 'R59',
      severity: 'error',
      message: "Individual 'Pending' type 'Missing' does not reference a declared class.",
      context: { individual: 'Pending', ref: 'Missing', field: 'type' },
    });
    expect(typeIssue).toMatchObject({
      targetKind: 'individual',
      targetName: 'Pending',
    });

    const propertyIssue = locateFinding({
      ruleId: 'R60',
      severity: 'error',
      message: "Individual 'Pending' property 'code' is not declared on class 'OrderStatus'.",
      context: { individual: 'Pending', property: 'code' },
    });
    expect(propertyIssue).toMatchObject({
      targetKind: 'individual',
      targetName: 'Pending',
    });

    const schemaIssue = locateFinding({
      ruleId: 'SCHEMA',
      severity: 'error',
      message: 'must have required property \'type\'',
      location: { key: 'individuals.Pending' },
      context: {},
    });
    expect(schemaIssue).toMatchObject({
      targetKind: 'individual',
      targetName: 'Pending',
    });
  });
});
