/**
 * JSON Schema 2020-12 structural validation wrapper.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/schema_validator.py.
 * Engine note: the Python original uses jsonschema's Draft202012Validator;
 * this port uses ajv, so finding `message` strings follow ajv's wording
 * (M6/M13 — no jsonschema text is emulated). Key paths and finding shapes
 * align verbatim with schema_validator.py, but counts are NOT equal: an
 * `if`/`then` violation makes ajv report the inner `then` failure AND an
 * outer `must match "then" schema` error, where jsonschema reports only the
 * inner one (engine-inherent; the Task 13 parity ledger tolerates the extra
 * outer SCHEMA finding as a known difference).
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// NodeNext CJS interop: the namespace default binding is not constructable in
// TypeScript, so take the named class export — the same `Ajv2020` class the
// module's default binding points at.
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ValidateFunction } from 'ajv/dist/2020.js';
import type { SourceLocation } from './model.js';
import { Severity, type Finding } from './report.js';
import type { LineInfoMap } from './sourceMapping.js';

/** Path of the bundled core-ontology schema, next to this module (src or dist). */
export function bundledOntologySchemaPath(): string {
  return fileURLToPath(new URL('./schemas/aol.schema.json', import.meta.url));
}

/** Path of the bundled data-binding schema, next to this module (src or dist). */
export function bundledBindingSchemaPath(): string {
  return fileURLToPath(new URL('./schemas/aol.binding.schema.json', import.meta.url));
}

function compileSchema(schema: Record<string, unknown>): ValidateFunction {
  // strict:false tolerates annotation keywords ajv does not model; no
  // ajv-formats — the Python Draft202012Validator usage leaves formats
  // unchecked (schema_validator.py:41). `logger:false` keeps that parity:
  // ajv would otherwise warn per unregistered format (`uri-reference`)
  // while jsonschema ignores formats silently.
  const ajv = new Ajv2020({ allErrors: true, strict: false, logger: false });
  return ajv.compile(schema);
}

/**
 * Validates AOL documents against a JSON Schema (draft 2020-12).
 */
export class SchemaValidator {
  private readonly validateFn: ValidateFunction;

  /**
   * Create a schema validator.
   *
   * @param schemaPathOrObject Path to the JSON Schema file, or an already
   *   loaded schema object (browser-safe; no `node:fs`). If omitted, loads
   *   the bundled schema at `schemas/aol.schema.json`.
   */
  constructor(schemaPathOrObject: string | Record<string, unknown> = bundledOntologySchemaPath()) {
    const schema =
      typeof schemaPathOrObject === 'string'
        ? (JSON.parse(readFileSync(schemaPathOrObject, 'utf-8')) as Record<string, unknown>)
        : schemaPathOrObject;
    this.validateFn = compileSchema(schema);
  }

  /** Browser-safe: compile an in-memory schema object without reading disk. */
  static fromObject(schema: Record<string, unknown>): SchemaValidator {
    return new SchemaValidator(schema);
  }

  /**
   * Run JSON Schema validation on raw document data.
   *
   * @param rawData The raw object from YAML/JSON parsing.
   * @param filePath The source file path (for location context).
   * @returns A list of Findings, one per schema error.
   */
  validate(rawData: Record<string, unknown>, filePath: string, lineMap?: LineInfoMap): Finding[] {
    this.validateFn(rawData);
    // `validateFn.errors` is the same array `ajv.validate()` would mirror
    // onto `ajv.errors`; per-schema storage is required because a compiled
    // function is reused across calls.
    const errors: ValidateFunction['errors'] = this.validateFn.errors ?? [];
    const findings: Finding[] = [];

    for (const err of errors) {
      const pathStr = formatPath(err.instancePath);
      const path = err.instancePath.split('/').slice(1)
        .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
      const params = { ...err.params };
      const field = params.additionalProperty ?? params.missingProperty ?? params.propertyName ?? err.propertyName;
      if (typeof field === 'string') path.push(field);
      const value = path.reduce<unknown>((current, segment) =>
        current !== null && typeof current === 'object' && Object.hasOwn(current, segment)
          ? (current as Record<string, unknown>)[segment]
          : undefined, rawData);
      if (value !== undefined) {
        params.actualType = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
        if (value === null || typeof value !== 'object') {
          params.actual = typeof value === 'string' ? value.slice(0, 200) : value;
        }
      }
      const location: SourceLocation = {
        filePath,
        line: -1,
        column: -1,
        endLine: -1,
        key: pathStr !== '' ? pathStr : '(root)',
      };
      findings.push({
        ruleId: 'SCHEMA',
        severity: Severity.ERROR,
        message: err.message ?? '',
        location,
        context: {
          schema_path: pathStr,
          validator: err.keyword,
          validator_value: safeRepr(err.params),
        },
        ...(lineMap && {
          diagnostic: {
            path,
            keyword: err.keyword,
            params,
            ...(err.keyword !== 'required' && lineMap.locateExact(path)),
          },
        }),
      });
    }

    return findings;
  }
}

/**
 * Format a JSON Pointer instancePath as a dotted string (port of
 * `_format_path` on the equivalent absolute_path tuple: `/classes/Person` →
 * `classes.Person`; numeric segments append `[i]` to the previous part).
 */
function formatPath(instancePath: string): string {
  const parts: string[] = [];
  for (const rawSegment of instancePath.split('/')) {
    // A JSON Pointer starts with '/' (or is empty): the leading empty
    // segment carries no information and is skipped.
    if (parts.length === 0 && rawSegment === '') continue;
    if (/^\d+$/.test(rawSegment)) {
      const p = Number(rawSegment);
      if (parts.length > 0) {
        parts[parts.length - 1] = `${parts[parts.length - 1]}[${p}]`;
      } else {
        parts.push(`[${p}]`);
      }
    } else {
      // JSON Pointer unescaping: `~1` → `/`, `~0` → `~`.
      parts.push(rawSegment.replace(/~1/g, '/').replace(/~0/g, '~'));
    }
  }
  return parts.join('.');
}

/** Safe repr for the `validator_value` context (port of `_safe_repr`). */
function safeRepr(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  try {
    const s = JSON.stringify(value);
    if (s === undefined) return String(value).slice(0, 200);
    if (s.length > 200) return s.slice(0, 197) + '...';
    return s;
  } catch {
    return String(value).slice(0, 200);
  }
}
