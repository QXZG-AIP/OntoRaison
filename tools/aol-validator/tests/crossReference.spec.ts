/**
 * Integration tests for cross-reference rules.
 *
 * Port of $PY/tests/test_rules/test_cross_reference.py.
 */
import { describe, expect, it } from 'vitest';
import { assertHasError, assertNoError, validateFixture } from './helpers.js';

describe('TestRelationships', () => {
  it('R18: min > max', () => {
    // min_gt_max
    const report = validateFixture('invalid_min_gt_max.yaml');
    assertHasError(report, 'R18');
  });
});

describe('TestTypeConsistency', () => {
  it('R21: type enum without values — SCHEMA or R21 must flag it', () => {
    // enum_no_values: caught by the SCHEMA validator (schema requires
    // 'values' when type=enum). The semantic R21 rule provides
    // defense-in-depth when continueOnSchemaErrors is used.
    const report = validateFixture('invalid_enum_no_values.yaml', {
      continueOnSchemaErrors: true,
    });
    const errors = report.allFindings.filter((f) => f.ruleId === 'SCHEMA' || f.ruleId === 'R21');
    expect(
      errors.length,
      `Expected SCHEMA or R21 error but found none.\nActual findings:\n${report.formatText()}`,
    ).toBeGreaterThan(0);
  });
});

describe('TestRemovedInheritanceFields', () => {
  it('subclassOf is a schema error', () => {
    const report = validateFixture('invalid_unknown_class_field_subclassof.yaml');
    assertHasError(report, 'SCHEMA');
  });

  it('abstract is a schema error', () => {
    const report = validateFixture('invalid_unknown_class_field_abstract.yaml');
    assertHasError(report, 'SCHEMA');
  });
});

describe('TestRemovedPairsSyntax', () => {
  it('pairs field is a schema error', () => {
    const report = validateFixture('invalid_unknown_relationship_field_pairs.yaml');
    assertHasError(report, 'SCHEMA');
  });

  it('from as an array is a schema error', () => {
    const report = validateFixture('invalid_from_array.yaml');
    assertHasError(report, 'SCHEMA');
  });
});

describe('TestRemovedIndividuals', () => {
  it('undeclared individual type fails R59 and stays schema-valid', () => {
    const report = validateFixture('invalid_individual_ref.yaml');
    assertNoError(report, 'SCHEMA');
    assertHasError(report, 'R59');
  });
});
