/**
 * Port of $PY/src/aol_validator/schema_validator.py behavior tests.
 *
 * Engine note (M6/M13): the Python original uses jsonschema's
 * Draft202012Validator; this port uses ajv, so message-wording assertions
 * pin ajv's actual strings instead of jsonschema's. Structural assertions
 * (finding counts, ruleId, severity, key paths, context shape) are
 * value-for-value.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  SchemaValidator,
  bundledBindingSchemaPath,
  bundledOntologySchemaPath,
} from '../src/schemaValidator.js';
import { Severity } from '../src/report.js';
import { parseAolContent } from '../src/parser.js';
import { fixturesDir, loadFixture } from './helpers.js';

const validator = new SchemaValidator();

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'aol-schema-'));
  tempDirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe('bundled schema paths', () => {
  it('resolve under a `schemas/` directory next to the module', () => {
    expect(bundledOntologySchemaPath().endsWith(path.join('schemas', 'aol.schema.json'))).toBe(
      true,
    );
    expect(bundledBindingSchemaPath().endsWith(path.join('schemas', 'aol.binding.schema.json'))).toBe(
      true,
    );
  });
});

describe('SchemaValidator — bundled ontology schema', () => {
  it('accepts organization.aol.yaml (0 findings)', () => {
    const doc = loadFixture('organization.aol.yaml');
    const findings = validator.validate(doc.rawData, `${fixturesDir}/organization.aol.yaml`);
    expect(findings).toEqual([]);
  });

  it('accepts production-line.aol.yaml (0 findings)', () => {
    const doc = loadFixture('production-line.aol.yaml');
    const findings = validator.validate(doc.rawData, `${fixturesDir}/production-line.aol.yaml`);
    expect(findings).toEqual([]);
  });

  it('flags an unknown class field with one SCHEMA error at classes.Agent', () => {
    const filePath = `${fixturesDir}/invalid_unknown_class_field_abstract.yaml`;
    const findings = validator.validate(loadFixture('invalid_unknown_class_field_abstract.yaml').rawData, filePath);
    expect(findings).toHaveLength(1);
    expect(findings[0].ruleId).toBe('SCHEMA');
    expect(findings[0].severity).toBe(Severity.ERROR);
    expect(findings[0].location?.key).toBe('classes.Agent');
    expect(findings[0].context.validator).toBe('additionalProperties');
  });

  it('SCHEMA finding shape: -1 line/column/endLine and exactly the 3 snake_case context keys', () => {
    const filePath = `${fixturesDir}/invalid_unknown_class_field_abstract.yaml`;
    const [finding] = validator.validate(
      loadFixture('invalid_unknown_class_field_abstract.yaml').rawData,
      filePath,
    );
    // engine wording (M13): ajv message text, not jsonschema's.
    expect(finding.message).toBe('must NOT have additional properties');
    expect(finding.location).toEqual({
      filePath,
      line: -1,
      column: -1,
      endLine: -1,
      key: 'classes.Agent',
    });
    expect(finding.context).toEqual({
      schema_path: 'classes.Agent',
      validator: 'additionalProperties',
      validator_value: '{"additionalProperty":"abstract"}',
    });
  });

  it('reports a root required error for the empty object', () => {
    const findings = validator.validate({}, '<inline>');
    expect(findings).toHaveLength(1);
    expect(findings[0].ruleId).toBe('SCHEMA');
    expect(findings[0].location?.key).toBe('(root)');
    // schema_path keeps the raw formatted path (empty at root), mirroring
    // schema_validator.py:45-58 where only location.key falls back to '(root)'.
    expect(findings[0].context.schema_path).toBe('');
    expect(findings[0].context.validator).toBe('required');
    expect(findings[0].context.validator_value).toBe('{"missingProperty":"ontology"}');
    // engine wording (M13): ajv message text.
    expect(findings[0].message).toBe("must have required property 'ontology'");
  });
});

describe('SchemaValidator — aolVersion', () => {
  function schemaFindings(content: string) {
    return validator.validate(parseAolContent(content).rawData, '<inline>');
  }

  it('accepts strict semver values, including prerelease and build suffixes', () => {
    for (const value of ['0.9.0', '1.2.3-rc.1', '1.2.3+build.5']) {
      expect(schemaFindings(`ontology: test.aolversion\naolVersion: ${value}\n`)).toEqual([]);
    }
  });

  it('rejects a `v` prefix', () => {
    const findings = schemaFindings('ontology: test.aolversion\naolVersion: v0.9.0\n');
    expect(findings).toHaveLength(1);
    expect(findings[0].ruleId).toBe('SCHEMA');
    expect(findings[0].severity).toBe(Severity.ERROR);
    expect(findings[0].location?.key).toBe('aolVersion');
  });

  it('rejects a semver range', () => {
    const findings = schemaFindings('ontology: test.aolversion\naolVersion: ">=0.9.0"\n');
    expect(findings).toHaveLength(1);
    expect(findings[0].ruleId).toBe('SCHEMA');
    expect(findings[0].severity).toBe(Severity.ERROR);
    expect(findings[0].location?.key).toBe('aolVersion');
  });
});

describe('SchemaValidator — custom schemaPath', () => {
  it('compiles a permissive `{}` schema and reports no findings', () => {
    const dir = makeTempDir();
    const schemaPath = path.join(dir, 'empty.schema.json');
    writeFileSync(schemaPath, JSON.stringify({}), 'utf-8');
    const custom = new SchemaValidator(schemaPath);
    const findings = custom.validate({ ontology: 'anything', classes: 42 }, '<inline>');
    expect(findings).toEqual([]);
  });

  it('compiles the bundled binding schema and rejects an empty document', () => {
    const bindingValidator = new SchemaValidator(bundledBindingSchemaPath());
    const findings = bindingValidator.validate({}, '<inline>');
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((f) => f.ruleId === 'SCHEMA' && f.severity === Severity.ERROR)).toBe(
      true,
    );
    expect(findings.some((f) => f.context.validator === 'required')).toBe(true);
  });
});

describe('formatPath — dotted key formatting (port of _format_path)', () => {
  // Exercised through real schema errors; instancePath `/a/b` style.
  it('formats nested class property paths', () => {
    const filePath = `${fixturesDir}/invalid_unknown_class_field_abstract.yaml`;
    const findings = validator.validate(
      {
        ontology: 'path.test',
        classes: { Agent: { abstract: true } },
      },
      filePath,
    );
    expect(findings.map((f) => f.location?.key)).toEqual(['classes.Agent']);
  });

  it('formats array indices as [i] on the previous segment', () => {
    // `imports` is an array in the schema; an item that is neither string nor
    // object violates any of its subschemas — index lands in the key path.
    const findings = validator.validate(
      { ontology: 'path.test', imports: [3] },
      '<inline>',
    );
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.some((f) => f.location?.key.startsWith('imports[0]'))).toBe(true);
  });

  it('formats a top-level scalar error as its single-segment key', () => {
    const findings = validator.validate({ ontology: 3 }, '<inline>');
    expect(findings.map((f) => f.location?.key)).toEqual(['ontology']);
    expect(findings[0].context.validator).toBe('type');
  });
});
