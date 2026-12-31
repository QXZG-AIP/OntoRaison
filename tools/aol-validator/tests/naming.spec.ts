/**
 * Unit tests for naming rules.
 *
 * Port of $PY/tests/test_rules/test_naming.py.
 * Task 2: R6/R10 cover top-level individuals (five-way uniqueness).
 */
import { describe, expect, it } from 'vitest';
import { validateContent } from '../src/index.js';
import { assertHasError, validateFixture } from './helpers.js';

describe('TestNamingRules', () => {
  it('R10: Name collision across sections', () => {
    // duplicate_cross_section_name
    const report = validateFixture('invalid_duplicate_name.yaml');
    assertHasError(report, 'R10');
  });

  it('R11: Duplicate import alias', () => {
    // duplicate_import_alias_detected
    const report = validateFixture('invalid_import_alias.yaml');
    assertHasError(report, 'R11');
  });

  it('R6: individual name that is a datatype keyword', () => {
    const yamlContent = `
ontology: test.r6.individuals
classes:
  C: {}
individuals:
  string:
    type: C
`;
    // Schema termName rejects datatype keywords; R6 is defense-in-depth.
    const report = validateContent(yamlContent, {
      filePath: 'r6i.aol.yaml',
      continueOnSchemaErrors: true,
    });
    const found = report.allFindings.filter((f) => f.ruleId === 'R6');
    expect(found).toHaveLength(1);
    expect(found[0].message).toBe("Individual name 'string' is a reserved datatype keyword.");
    expect(found[0].context).toEqual({ name: 'string', section: 'individuals' });
  });

  it('R10: individual name collides with a class', () => {
    const yamlContent = `
ontology: test.r10.individuals.class
classes:
  Pending: {}
individuals:
  Pending:
    type: Pending
`;
    const report = validateContent(yamlContent, { filePath: 'r10ic.aol.yaml' });
    const found = report.allFindings.filter((f) => f.ruleId === 'R10');
    expect(found).toHaveLength(1);
    expect(found[0].message).toBe("Name 'Pending' is used as both a class and a individual.");
    expect(found[0].context).toEqual({ name: 'Pending', sections: ['classes', 'individuals'] });
  });

  it('R10: individual name collides with a relationship', () => {
    const yamlContent = `
ontology: test.r10.individuals.relationship
classes:
  Exam: {}
relationships:
  placedOn: { from: Exam, to: Exam }
individuals:
  placedOn:
    type: Exam
`;
    const report = validateContent(yamlContent, { filePath: 'r10ir.aol.yaml' });
    const found = report.allFindings.filter((f) => f.ruleId === 'R10');
    expect(found).toHaveLength(1);
    expect(found[0].message).toBe(
      "Name 'placedOn' is used as both a relationship and a individual.",
    );
    expect(found[0].context).toEqual({
      name: 'placedOn',
      sections: ['relationships', 'individuals'],
    });
  });

  it('R10: individual name collides with a metric', () => {
    const yamlContent = `
ontology: test.r10.individuals.metric
classes:
  Exam: {}
metrics:
  examScore:
    displayName: 考试成绩
    description: d
    guidance: g
    facts: [Exam]
individuals:
  examScore:
    type: Exam
`;
    const report = validateContent(yamlContent, { filePath: 'r10im.aol.yaml' });
    const found = report.allFindings.filter((f) => f.ruleId === 'R10');
    expect(found).toHaveLength(1);
    expect(found[0].message).toBe(
      "Name 'examScore' is used as both a metric and a individual.",
    );
    expect(found[0].context).toEqual({ name: 'examScore', sections: ['metrics', 'individuals'] });
  });

  it('R10: individual name collides with a standard', () => {
    const yamlContent = `
ontology: test.r10.individuals.standard
classes:
  Exam: {}
standards:
  examScore:
    displayName: 成绩等级
    description: d
    definition: |
      - x
individuals:
  examScore:
    type: Exam
`;
    const report = validateContent(yamlContent, { filePath: 'r10is.aol.yaml' });
    const found = report.allFindings.filter((f) => f.ruleId === 'R10');
    expect(found).toHaveLength(1);
    expect(found[0].message).toBe(
      "Name 'examScore' is used as both a standard and a individual.",
    );
    expect(found[0].context).toEqual({
      name: 'examScore',
      sections: ['standards', 'individuals'],
    });
  });
});
