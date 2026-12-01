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
});
