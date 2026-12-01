/**
 * Port of $PY/tests/test_property_constraint_schema.py — propertyConstraint
 * only accepts data properties: `type` is required and must be a datatype.
 *
 * The Python original built a raw Draft202012Validator; here SchemaValidator
 * wraps the same bundled `aol.schema.json`. Engine note (M13): Python
 * asserted only `len(errors) > 0` / `errors == []`; structural assertions
 * (count, key path, keyword) are pinned additionally from ajv's actual
 * output — no jsonschema message wording is reproduced.
 */
import { describe, expect, it } from 'vitest';
import { SchemaValidator } from '../src/schemaValidator.js';
import { Severity } from '../src/report.js';

const schemaValidator = new SchemaValidator();

function personProps(prop: Record<string, unknown>): Record<string, unknown> {
  return {
    ontology: 'test.pc',
    classes: { Person: { properties: { x: prop } } },
  };
}

describe('propertyConstraint schema (port of test_property_constraint_schema.py)', () => {
  it('test_schema_accepts_datatype_property', () => {
    // Python: errors == []
    expect(schemaValidator.validate(personProps({ type: 'string', required: true }), '<inline>')).toEqual([]);
  });

  it('test_schema_rejects_class_name_type', () => {
    // Python: len(errors) > 0. engine wording (M13) — pin ajv path/keyword.
    const findings = schemaValidator.validate(personProps({ type: 'Organization' }), '<inline>');
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((f) => f.ruleId === 'SCHEMA' && f.severity === Severity.ERROR)).toBe(true);
    expect(findings.some((f) => f.location?.key === 'classes.Person.properties.x.type')).toBe(true);
  });

  it('test_schema_rejects_missing_type', () => {
    // Python: len(errors) > 0. engine wording (M13) — pin ajv path/keyword.
    const findings = schemaValidator.validate(personProps({ required: true }), '<inline>');
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.some((f) => f.location?.key === 'classes.Person.properties.x')).toBe(true);
    expect(findings.some((f) => f.context.validator === 'required')).toBe(true);
  });

  it('test_schema_rejects_inline_cardinality', () => {
    // Python: len(errors) > 0. engine wording (M13) — pin ajv path/keyword.
    const findings = schemaValidator.validate(
      personProps({ type: 'string', cardinality: 'many-to-one' }),
      '<inline>',
    );
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.some((f) => f.location?.key === 'classes.Person.properties.x')).toBe(true);
    expect(
      findings.some((f) => f.context.validator === 'additionalProperties'),
    ).toBe(true);
  });

  it('test_schema_rejects_qualified_class_type', () => {
    // Python: len(errors) > 0. engine wording (M13) — pin ajv path/keyword.
    const findings = schemaValidator.validate(personProps({ type: 'hr:JobTitle' }), '<inline>');
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.some((f) => f.location?.key === 'classes.Person.properties.x.type')).toBe(true);
  });
});
