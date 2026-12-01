/**
 * Shared helpers for AOL validation.
 *
 * Port of $PY/src/aol_validator/utils.py. Only DATATYPE_KEYWORDS is needed
 * by the rules mounted so far; the RefString helpers are ported when the
 * rules that consume them land (Tasks 7–9).
 */

// ── Data type keywords (reserved, cannot be used as term names) ──────────────

export const DATATYPE_KEYWORDS: ReadonlySet<string> = new Set([
  'string',
  'integer',
  'number',
  'boolean',
  'array',
  'object',
  'date',
  'datetime',
  'uri',
  'enum',
]);

// ── Python-dict semantics for JS containers ────────────────────────────────

/**
 * Fresh dictionary container with Python `dict` key semantics: `__proto__`
 * (and any other Object.prototype member) is stored as a plain own key
 * instead of hitting the prototype setter, so entries built from document
 * names round-trip exactly like Python dict keys. All raw→model dict
 * collections in parser.ts / bindingParser.ts build through this helper.
 */
export function newDict<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}
