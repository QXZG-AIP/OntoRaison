/**
 * Shared test helpers.
 *
 * Verbatim port of $PY/tests/helpers.py (fixtures_dir / load_fixture /
 * validate_fixture / assert_has_error / assert_no_error), failure messages
 * character-for-character identical and embedding `report.formatText()`.
 */

import { fileURLToPath } from 'node:url';
import { loadAolFile } from '../src/parser.js';
import type { AolDocument } from '../src/model.js';
import type { ValidationReport } from '../src/report.js';
import { validate, type ValidateOptions } from '../src/index.js';

/** Absolute path of the `tests/fixtures` directory. */
export const fixturesDir: string = fileURLToPath(new URL('./fixtures', import.meta.url));

/** Load and parse a fixture file (relative to `fixturesDir`) into an AolDocument. */
export function loadFixture(name: string): AolDocument {
  return loadAolFile(`${fixturesDir}/${name}`);
}

/** Run full validation on a fixture file. Extra opts passed to validate(). */
export function validateFixture(name: string, opts?: ValidateOptions): ValidationReport {
  return validate(`${fixturesDir}/${name}`, opts);
}

/** Assert that a report contains at least one error for the given rule. */
export function assertHasError(report: ValidationReport, ruleId: string): void {
  const errors = report.allFindings.filter((f) => f.ruleId === ruleId);
  if (errors.length === 0) {
    throw new Error(
      `Expected error with rule_id='${ruleId}' but found none.\n` +
        `Actual findings:\n${report.formatText()}`,
    );
  }
}

/** Assert that a report contains no error for the given rule. */
export function assertNoError(report: ValidationReport, ruleId: string): void {
  const errors = report.allFindings.filter((f) => f.ruleId === ruleId);
  if (errors.length !== 0) {
    throw new Error(
      `Expected no error with rule_id='${ruleId}' but found ${errors.length}.\n` +
        `Actual findings:\n${report.formatText()}`,
    );
  }
}
