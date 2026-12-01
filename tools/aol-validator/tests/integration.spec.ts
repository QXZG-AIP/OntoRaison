/**
 * Integration tests against the official example ontology files.
 *
 * Port of $PY/tests/test_integration.py.
 */
import { describe, expect, it } from 'vitest';
import { validate } from '../src/index.js';
import { fixturesDir } from './helpers.js';

describe('TestOfficialExamples', () => {
  it('organization.aol.yaml has 0 errors', () => {
    // organization_example_is_valid
    const report = validate(`${fixturesDir}/organization.aol.yaml`);
    expect(
      report.errorCount,
      `Expected 0 errors in organization.aol.yaml but got ${report.errorCount}:\n${report.formatText()}`,
    ).toBe(0);
  });

  it('production-line.aol.yaml has 0 errors', () => {
    // production_line_example_is_valid
    const report = validate(`${fixturesDir}/production-line.aol.yaml`);
    expect(
      report.errorCount,
      `Expected 0 errors in production-line.aol.yaml but got ${report.errorCount}:\n${report.formatText()}`,
    ).toBe(0);
  });
});
