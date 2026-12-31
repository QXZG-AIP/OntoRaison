/**
 * Schema + parser tests for top-level `individuals` (AOL v0.10).
 *
 * Task 1: accept and parse. Task 3: R59 type refs and R60 property values.
 */
import { describe, expect, it } from 'vitest';
import { validateContent } from '../src/index.js';
import { parseAolContent } from '../src/parser.js';
import { SchemaValidator } from '../src/schemaValidator.js';
import { assertHasError, assertNoError, validateFixture } from './helpers.js';

const validator = new SchemaValidator();

const MINIMAL_YAML = `
ontology: test.individuals
classes:
  OrderStatus: {}
individuals:
  Pending:
    type: OrderStatus
`;

const PARSE_YAML = `
ontology: test.individuals.parse
classes:
  OrderStatus: {}
individuals:
  Pending:
    type: OrderStatus
    properties:
      code: pending
      meta:
        rank: 1
        tags: [open, wait]
`;

describe('individuals schema', () => {
  it('accepts a minimal named individual and validateContent reports no error', () => {
    const report = validateContent(MINIMAL_YAML, { filePath: 'test.aol.yaml' });
    expect(report.errorCount).toBe(0);
  });

  it('rejects an individual missing type', () => {
    const doc = {
      ontology: 'test.individuals',
      classes: { OrderStatus: {} },
      individuals: { Pending: {} },
    };
    expect(validator.validate(doc, '<inline>').length).toBeGreaterThan(0);
  });

  it('rejects unknown fields on individualDef', () => {
    const doc = {
      ontology: 'test.individuals',
      classes: { OrderStatus: {} },
      individuals: { Pending: { type: 'OrderStatus', extra: true } },
    };
    expect(validator.validate(doc, '<inline>').length).toBeGreaterThan(0);
  });

  it('rejects a non-termName individual name', () => {
    const doc = {
      ontology: 'test.individuals',
      classes: { OrderStatus: {} },
      individuals: { '123Pending': { type: 'OrderStatus' } },
    };
    expect(validator.validate(doc, '<inline>').length).toBeGreaterThan(0);
  });
});

describe('individuals parser', () => {
  it('parses typeRef, default aliases/labels, raw properties, and location', () => {
    const doc = parseAolContent(PARSE_YAML, 'test.aol.yaml');
    expect(doc.individuals.Pending).toBeDefined();
    const pending = doc.individuals.Pending;
    expect(pending.typeRef).toBe('OrderStatus');
    expect(pending.aliases).toEqual([]);
    expect(pending.labels).toEqual([]);
    expect(pending.properties).toEqual({
      code: 'pending',
      meta: { rank: 1, tags: ['open', 'wait'] },
    });
    expect(pending.location?.line).toBe(6);
  });

  it('gives a document without individuals an empty map', () => {
    const doc = parseAolContent('ontology: test.empty\n', 'empty.aol.yaml');
    expect(Object.keys(doc.individuals)).toEqual([]);
  });
});

function findingsFor(content: string, ruleId: string) {
  return validateContent(content, { filePath: 'test.aol.yaml' }).allFindings.filter(
    (f) => f.ruleId === ruleId,
  );
}

const R59_UNDECLARED = `
ontology: test.r59
classes:
  OrderStatus: {}
individuals:
  Approved:
    type: NoSuchClass
`;

const R59_OK = `
ontology: test.r59
classes:
  OrderStatus: {}
individuals:
  Approved:
    type: OrderStatus
`;

const R59_QUALIFIED = `
ontology: test.r59
imports:
  - { module: qxzg.hr, alias: hr }
classes:
  OrderStatus: {}
individuals:
  Approved:
    type: hr:OrderStatus
`;

const R60_HEADER = `
ontology: test.r60
classes:
  OrderStatus:
    properties:
      code: { type: string, required: true }
      sortOrder: { type: integer, min: 0, max: 10 }
      grade: { type: enum, values: [A, B, C] }
      label: { type: string, minLength: 2, maxLength: 4, pattern: '^[A-Z]+$' }
      tags: { type: array, items: { type: string }, minCount: 2, maxCount: 3 }
individuals:
`;

describe('R59 individual type reference', () => {
  it('errors when type names an undeclared class', () => {
    const findings = findingsFor(R59_UNDECLARED, 'R59');
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].message).toBe(
      "Individual 'Approved' type 'NoSuchClass' does not reference a declared class.",
    );
  });

  it('accepts a type that names a declared class', () => {
    expect(findingsFor(R59_OK, 'R59')).toEqual([]);
  });

  it('skips a Prefix:Class qualified type', () => {
    expect(findingsFor(R59_QUALIFIED, 'R59')).toEqual([]);
  });

  it('fixture invalid_individual_ref.yaml fails R59', () => {
    const report = validateFixture('invalid_individual_ref.yaml');
    assertNoError(report, 'SCHEMA');
    assertHasError(report, 'R59');
  });
});

describe('R60 individual property values', () => {
  it('accepts conforming scalar values', () => {
    const yaml =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      sortOrder: 2\n      grade: A\n';
    expect(findingsFor(yaml, 'R60')).toEqual([]);
  });

  it('errors when a property key is not declared on the owning class', () => {
    const yaml =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      bogus: 1\n';
    const findings = findingsFor(yaml, 'R60');
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].message).toBe(
      "Individual 'Approved' property 'bogus' is not declared on class 'OrderStatus'.",
    );
  });

  it('errors when a required property is missing', () => {
    const yaml = R60_HEADER + '  Approved:\n    type: OrderStatus\n    properties:\n      sortOrder: 2\n';
    const findings = findingsFor(yaml, 'R60');
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].message).toBe(
      "Individual 'Approved' is missing required property 'OrderStatus.code'.",
    );
  });

  it('errors when a value has the wrong type', () => {
    const yaml =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      sortOrder: notanint\n';
    expect(findingsFor(yaml, 'R60').length).toBeGreaterThan(0);
  });

  it('errors when a numeric value is outside min/max', () => {
    const yaml =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      sortOrder: 99\n';
    const findings = findingsFor(yaml, 'R60');
    expect(findings[0].message).toBe("Individual 'Approved' property 'sortOrder': value 99 > max 10.");
  });

  it('errors when a numeric value is below min', () => {
    const yaml =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      sortOrder: -1\n';
    const findings = findingsFor(yaml, 'R60');
    expect(findings[0].message).toBe("Individual 'Approved' property 'sortOrder': value -1 < min 0.");
  });

  it('accepts a numeric value at the min boundary', () => {
    const yaml =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      sortOrder: 0\n';
    expect(findingsFor(yaml, 'R60')).toEqual([]);
  });

  it('errors when a string value violates minLength/maxLength/pattern', () => {
    const tooShort =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      label: A\n';
    const tooLong =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      label: ABCDE\n';
    const badPattern =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      label: ab\n';
    expect(findingsFor(tooShort, 'R60')[0].message).toBe(
      "Individual 'Approved' property 'label': length 1 < minLength 2.",
    );
    expect(findingsFor(tooLong, 'R60')[0].message).toBe(
      "Individual 'Approved' property 'label': length 5 > maxLength 4.",
    );
    expect(findingsFor(badPattern, 'R60')[0].message).toBe(
      "Individual 'Approved' property 'label': value 'ab' does not match pattern '^[A-Z]+$'.",
    );
  });

  it('errors when a value is outside the enum', () => {
    const yaml =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      grade: Z\n';
    expect(findingsFor(yaml, 'R60')[0].message).toBe(
      "Individual 'Approved' property 'grade': value 'Z' not in enum values ['A', 'B', 'C'].",
    );
  });

  it('does not check array items or minCount/maxCount in v1', () => {
    const yaml =
      R60_HEADER +
      '  Approved:\n    type: OrderStatus\n    properties:\n      code: APPROVED\n      tags: [1]\n';
    expect(findingsFor(yaml, 'R60')).toEqual([]);
  });

  it("does not reject properties.name when the class declares name", () => {
    const yaml = `
ontology: test.r60.name
classes:
  Person:
    properties:
      name: { type: string }
individuals:
  alice:
    type: Person
    properties:
      name: x
`;
    expect(findingsFor(yaml, 'R60')).toEqual([]);
  });

  it('skips property checks when type is Prefix:Class', () => {
    const yaml = `
ontology: test.r60.qualified
imports:
  - { module: qxzg.hr, alias: hr }
classes:
  OrderStatus:
    properties:
      code: { type: string, required: true }
individuals:
  Approved:
    type: hr:OrderStatus
    properties:
      bogus: 1
`;
    expect(findingsFor(yaml, 'R59')).toEqual([]);
    expect(findingsFor(yaml, 'R60')).toEqual([]);
  });
});
