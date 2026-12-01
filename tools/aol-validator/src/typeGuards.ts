/**
 * Canonical runtime type guards for the aol-validator package.
 *
 * These mirror Python `isinstance(x, dict)` checks in the reference
 * implementation ($PY/src/aol_validator/parser.py and rules).
 */

/** `isinstance(value, dict)` — arrays are not dicts. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
