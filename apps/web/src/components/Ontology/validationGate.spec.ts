import { describe, expect, it } from 'vitest';
import {
  BROWSER_VALIDATION_BUDGET_CLASSES,
  BROWSER_VALIDATION_BUDGET_MS,
  createValidationSession,
  evaluateOntologyGate,
  pairPrecheck,
  runGuardedOntologyGate,
} from './validationGate';

/** Same document the API write-gate spec treats as an error (schema minItems). */
const EMPTY_FACTS = `ontology: demo
version: "1"
displayName: Demo
classes:
  Order:
    displayName: Order
metrics:
  EmptyFacts:
    displayName: Empty
    description: none
    guidance: none
    facts: []
`;

const WARNING_ONLY = `ontology: demo
version: "1"
displayName: Demo
classes:
  Order:
    displayName: Order
    properties:
      tags:
        type: array
`;

const VALID = `ontology: demo
version: "1"
displayName: Demo
classes:
  Order:
    displayName: Order
`;

function ontologyWithClasses(count: number): string {
  const classes = Array.from({ length: count }, (_, index) => {
    const name = `Class${index}`;
    return `  ${name}:\n    displayName: ${name}`;
  }).join('\n');
  return `ontology: budget.demo\nversion: "1"\ndisplayName: Budget\nclasses:\n${classes}\n`;
}

describe('evaluateOntologyGate', () => {
  it('blocks empty facts as an error', () => {
    const gate = evaluateOntologyGate(EMPTY_FACTS);
    expect(gate.blocked).toBe(true);
    expect(gate.errorMessages.length).toBeGreaterThan(0);
  });

  it('blocks illegal YAML', () => {
    const gate = evaluateOntologyGate('ontology: [');
    expect(gate.blocked).toBe(true);
    expect(gate.errorMessages.length).toBeGreaterThan(0);
  });

  it('blocks an empty draft without throwing', () => {
    expect(() => evaluateOntologyGate('')).not.toThrow();
    expect(evaluateOntologyGate('').blocked).toBe(true);
  });

  it('does not block a warning-only document', () => {
    const gate = evaluateOntologyGate(WARNING_ONLY);
    expect(gate.blocked).toBe(false);
    expect(gate.warningCount).toBeGreaterThan(0);
    expect(gate.errorMessages).toEqual([]);
  });

  it('keeps reporting errors across consecutive failures', () => {
    const first = evaluateOntologyGate('ontology: [');
    const second = evaluateOntologyGate(EMPTY_FACTS);
    expect(first.blocked).toBe(true);
    expect(second.blocked).toBe(true);
    expect(second.errorMessages).not.toEqual(first.errorMessages);
  });

  it('accepts a minimal ontology', () => {
    expect(evaluateOntologyGate(VALID).blocked).toBe(false);
  });
});

describe('validation race', () => {
  it('ignores a result after the ontology id or epoch changes', async () => {
    const session = createValidationSession();
    const ticket = session.current('o1');
    session.invalidate();
    const dropped = runGuardedOntologyGate(VALID, ticket, () => session.current('o1'));
    await expect(dropped).resolves.toBeNull();

    const fresh = session.current('o2');
    expect(session.accept(fresh, 'o1')).toBe(false);
    const applied = await runGuardedOntologyGate(EMPTY_FACTS, fresh, () => session.current('o2'));
    expect(applied?.blocked).toBe(true);
  });

  it('ignores a result when save bumps the epoch before apply', async () => {
    const session = createValidationSession();
    const ticket = session.current('o1');
    const pending = runGuardedOntologyGate(EMPTY_FACTS, ticket, () => session.current('o1'));
    session.invalidate();
    await expect(pending).resolves.toBeNull();
  });
});

describe('pairPrecheck', () => {
  const ontology = `ontology: shop
version: "1"
displayName: Shop
classes:
  Product:
    displayName: Product
  Category:
    displayName: Category
`;

  it('rejects the workspace import fixture quickly', () => {
    const started = performance.now();
    const result = pairPrecheck(`ontology: test
displayName: Test
version: 1.0.0
classes:
  Thing:
    displayName: Thing
    description: Test
`, `binding: shop.pg
boundOntology: test
boundOntologyVersion: 1.0.0
datasources:
  db:
    type: rdbms
    connection: db
    tables:
      products:
        columns:
          id: { type: string }
classBindings:
  Missing:
    source: db.tables.products
    mappings:
      name: id
`);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.ok).toBe(false);
  });

  it('rejects an illegal binding without using HTTP', () => {
    const result = pairPrecheck(ontology, 'binding: x\n');
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('does not treat warnings as a failed precheck when there are no errors', () => {
    const warnedOntology = `ontology: shop
version: "1"
displayName: Shop
classes:
  Product:
    displayName: Product
    properties:
      name:
        type: string
      tags:
        type: array
`;
    const binding = `binding: shop.pg
boundOntology: shop
boundOntologyVersion: "1"
description: ""
datasources:
  db:
    type: rdbms
    connection: db
    tables:
      products:
        keys:
          primary: [id]
        columns:
          id:
            type: string
          name:
            type: string
classBindings:
  Product:
    source: db.tables.products
    keys:
      primary: [id]
    mappings:
      name: name
`;
    const result = pairPrecheck(warnedOntology, binding);
    expect(result.errors).toEqual([]);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.ok).toBe(true);
  });
});

describe('browser validation budget', () => {
  it(`validates ${BROWSER_VALIDATION_BUDGET_CLASSES} classes under ${BROWSER_VALIDATION_BUDGET_MS}ms`, () => {
    const content = ontologyWithClasses(BROWSER_VALIDATION_BUDGET_CLASSES);
    const started = performance.now();
    const gate = evaluateOntologyGate(content);
    const elapsed = performance.now() - started;
    expect(gate.blocked).toBe(false);
    expect(elapsed).toBeLessThan(BROWSER_VALIDATION_BUDGET_MS);
  });
});
