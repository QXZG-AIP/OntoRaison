/**
 * Unit tests for naming rules.
 *
 * Port of $PY/tests/test_rules/test_naming.py.
 */
import { describe, it } from 'vitest';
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
});
