/**
 * Port of the structural-only cases from $PY/tests/test_binding.py:
 * `TestBindingStructuralValidation` (JSON Schema) and `TestBindingParsing`
 * (BindingDocument model shape, v0.5.0). These tests only use
 * `load_binding_file` / `SchemaValidator` / `parse_binding_document` and
 * never reference a B-rule ID or the package-level `validate()` entry, so
 * they belong to this layer; every other class in test_binding.py exercises
 * semantic rules and is ported with Tasks 8/9.
 *
 * Engine note (M6/M13): the Python original asserts jsonschema message text;
 * this port pins ajv's actual wording — where a message omits the offending
 * property name, the assertion moves to `context.validator_value` (ajv's
 * error params), never to invented message text.
 */
import { describe, expect, it } from 'vitest';
import { Severity, type Finding } from '../src/report.js';
import { SchemaValidator, bundledBindingSchemaPath } from '../src/schemaValidator.js';
import { loadBindingFile, parseBindingDocument } from '../src/bindingParser.js';
import { fixturesDir } from './helpers.js';

const bindingFixturePath = (name: string): string => `${fixturesDir}/binding/${name}`;

/** Error findings only (Python `[f for f in findings if f.severity == ERROR]`). */
function schemaErrors(raw: Record<string, unknown>, filePath = '<inline>'): Finding[] {
  const validator = new SchemaValidator(bundledBindingSchemaPath());
  return validator
    .validate(raw, filePath)
    .filter((f) => f.severity === Severity.ERROR);
}

/** Smallest schema-valid binding document (v0.5.0 shape) — `_minimal_raw`. */
function minimalRaw(): Record<string, unknown> {
  return {
    binding: 'test.minimal.pg',
    boundOntology: 'test.minimal',
    boundOntologyVersion: '1.0.0',
    datasources: { db: { type: 'rdbms', connection: 'db' } },
    classBindings: {
      Person: { source: 'db.tables.persons', mappings: { name: 'name' } },
    },
  };
}

describe('TestBindingStructuralValidation', () => {
  it('valid binding passes schema', () => {
    const filepath = bindingFixturePath('valid_basic.aol.binding.yaml');
    const doc = loadBindingFile(filepath);
    const validator = new SchemaValidator(bundledBindingSchemaPath());
    const errors = validator
      .validate(doc.rawData, filepath)
      .filter((f) => f.severity === Severity.ERROR);
    expect(errors).toEqual([]);
  });

  it('pairs binding fails schema (pairs syntax was removed)', () => {
    // Python test name kept verbatim; the docstring makes the intent
    // explicit: such a binding MUST now fail schema.
    const raw = {
      binding: 'test.pairs',
      boundOntology: 'test.pairs',
      datasources: { db: { type: 'rdbms', connection: 'db' } },
      classBindings: {
        Line: { source: 'db.tables.lines', mappings: { lineid: 'line_id' } },
      },
      relationshipBindings: {
        hasPaypoint: {
          pairs: [
            {
              source: {
                class: 'Line',
                datasource: 'db.tables.lines',
                keys: ['line_id'],
                joinOn: ['station_id'],
              },
              target: {
                class: 'Station',
                datasource: 'db.tables.stations',
                keys: ['station_id'],
              },
            },
            {
              source: {
                class: 'Station',
                datasource: 'db.tables.stations',
                keys: ['station_id'],
                joinOn: ['asset_id'],
              },
              target: {
                class: 'Asset',
                datasource: 'db.tables.assets',
                keys: ['asset_id'],
              },
            },
          ],
        },
      },
    };
    const errors = schemaErrors(raw, 'test.pairs.aol.binding.yaml');
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });

  it('minimal v0.5.0 binding passes schema', () => {
    expect(schemaErrors(minimalRaw())).toEqual([]);
  });

  it('schema rejects the removed top-level version field', () => {
    const raw = minimalRaw();
    raw.version = '1.0.0';
    const errors = schemaErrors(raw);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    // engine wording (M13): ajv's additionalProperties message is
    // "should NOT have additional properties" and omits the property name;
    // jsonschema said "'version' was unexpected". The name lives in the
    // error params (context.validator_value) instead.
    expect(errors.some((e) => String(e.context.validator_value).includes('version'))).toBe(
      true,
    );
  });

  it('schema requires boundOntologyVersion', () => {
    const raw = minimalRaw();
    delete raw.boundOntologyVersion;
    const errors = schemaErrors(raw);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    // ajv's required-property message does name the property.
    expect(errors.some((e) => e.message.includes('boundOntologyVersion'))).toBe(true);
  });

  it('mixed mode binding (pairs plus source/target) fails schema', () => {
    const raw = {
      binding: 'test.pairs',
      boundOntology: 'test.pairs',
      boundOntologyVersion: '1.0.0',
      datasources: { db: { type: 'rdbms', connection: 'db' } },
      classBindings: {
        Line: { source: 'db.tables.lines', mappings: { lineid: 'line_id' } },
      },
      relationshipBindings: {
        hasPaypoint: {
          source: {
            class: 'Line',
            datasource: 'db.tables.lines',
            keys: ['line_id'],
            joinOn: ['station_id'],
          },
          target: {
            class: 'Station',
            datasource: 'db.tables.stations',
            keys: ['station_id'],
          },
          pairs: [],
        },
      },
    };
    const errors = schemaErrors(raw, 'test.pairs.aol.binding.yaml');
    expect(errors.length).toBeGreaterThanOrEqual(1);
    // engine wording (M13): property name 'pairs' is in the ajv error
    // params, not in the generic additionalProperties message.
    expect(errors.some((e) => String(e.context.validator_value).includes('pairs'))).toBe(
      true,
    );
  });
});

describe('TestBindingParsing', () => {
  it('parses boundOntologyVersion into the model field', () => {
    const doc = loadBindingFile(bindingFixturePath('valid_basic.aol.binding.yaml'));
    expect(doc.boundOntology).toBe('test.binding');
    expect(doc.boundOntologyVersion).toBe('1.0.0');
  });

  it('binding document has no version field', () => {
    const doc = loadBindingFile(bindingFixturePath('valid_basic.aol.binding.yaml'));
    expect(doc).not.toHaveProperty('version');
  });

  it('missing boundOntologyVersion defaults to the empty string', () => {
    // Defaults to "" — schema and B27 report the problem; the parsing
    // layer never throws for it.
    const doc = parseBindingDocument({ binding: 'x', boundOntology: 'y' }, '<inline>');
    expect(doc.boundOntologyVersion).toBe('');
  });
});
